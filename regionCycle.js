// O banco reserva cada ciclo antes do envio, inclusive com mais de uma réplica.
module.exports = function makeCycle(db, agent) {
  let busy = false;
  return async function tick() {
    if (busy) return;
    busy = true;
    try {
      await db.q(`UPDATE bots SET last_region_cycle_at=now(),last_region_cycle_slot=0
        WHERE desired_online AND region_cycle_enabled AND last_online
        AND last_region_cycle_at IS NULL`);
      const { rows } = await db.q(`SELECT id FROM bots WHERE desired_online
        AND region_cycle_enabled AND last_online AND last_agent_seen > now()-interval '135 seconds'
        AND last_region_cycle_at <= now()-interval '10 minutes'
        ORDER BY last_region_cycle_at LIMIT 100`);
      async function worker() {
        while (rows.length) {
          const { id } = rows.shift();
          const {
            rows: [row],
          } = await db.q(
            `UPDATE bots SET last_region_cycle_at=now()
            WHERE id=$1 AND desired_online AND region_cycle_enabled AND last_online
            AND last_region_cycle_at <= now()-interval '10 minutes'
            RETURNING last_region_cycle_at::text AS stamp,last_region_cycle_slot,
            region_home_url,region_secondary_url`,
            [id],
          );
          if (!row) continue;
          const next = row.last_region_cycle_slot ? 0 : 1;
          try {
            const b = await db.get(id, true);
            if (!b?.desiredOnline || !b.regionCycleEnabled) continue;
            const result = await agent.call(b, '/teleport', 'POST', {
              destination: next ? row.region_secondary_url : row.region_home_url,
            });
            if (!result?.ok) throw Error(result?.error || 'Comando não confirmado');
            await db.q('UPDATE bots SET last_region_cycle_slot=$2 WHERE id=$1 AND last_region_cycle_at=$3', [
              id,
              next,
              row.stamp,
            ]);
            await db.log(id, 'Ciclo automático enviado: ' + (next ? 'secundária' : 'Home'));
          } catch (e) {
            await db.log(id, 'Falha no ciclo de regiões: ' + e.message);
          }
        }
      }
      await Promise.all(Array.from({ length: Math.min(rows.length, 4) }, worker));
    } catch (e) {
      console.error('Ciclo de regiões:', e.message);
    } finally {
      busy = false;
    }
  };
};

const { Pool } = require('pg');
const { encrypt, decrypt } = require('./crypto');

const rawDatabaseUrl = process.env.DATABASE_URL || '';
if (!rawDatabaseUrl) throw new Error('DATABASE_URL não configurada.');

let databaseUrl = rawDatabaseUrl;
try {
  const u = new URL(rawDatabaseUrl);
  // O SSL é controlado pelo Pool, evitando conflito com sslmode da URL.
  u.searchParams.delete('sslmode');
  u.searchParams.delete('uselibpqcompat');
  databaseUrl = u.toString();
} catch (e) {}

const isLocal = /localhost|127\.0\.0\.1/.test(databaseUrl);

const pool = new Pool({
  connectionString: databaseUrl,
  ssl: isLocal ? false : { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

async function q(t, p = []) {
  return pool.query(t, p);
}
async function init() {
  await q(`CREATE TABLE IF NOT EXISTS bots(
  id BIGSERIAL PRIMARY KEY,name TEXT NOT NULL,first_name TEXT NOT NULL,last_name TEXT NOT NULL,
  sl_password_enc TEXT NOT NULL DEFAULT '',start_location TEXT NOT NULL DEFAULT 'last',desired_online BOOLEAN NOT NULL DEFAULT false,
  agent_url TEXT NOT NULL,agent_secret_enc TEXT NOT NULL DEFAULT '',
  default_group_id TEXT NOT NULL DEFAULT '',default_role_id TEXT NOT NULL DEFAULT '',default_role_name TEXT NOT NULL DEFAULT '',
  home_url TEXT NOT NULL DEFAULT '',home_object_uuid TEXT NOT NULL DEFAULT '',auto_sit BOOLEAN NOT NULL DEFAULT false,auto_go_home BOOLEAN NOT NULL DEFAULT false,
  auto_accept_groups BOOLEAN NOT NULL DEFAULT true,allow_teleport_links BOOLEAN NOT NULL DEFAULT true,allow_rlv BOOLEAN NOT NULL DEFAULT false,
  only_allowed_admins BOOLEAN NOT NULL DEFAULT false,admin_names JSONB NOT NULL DEFAULT '[]',admin_uuids JSONB NOT NULL DEFAULT '[]',
  welcome_enabled BOOLEAN NOT NULL DEFAULT false,welcome_message TEXT NOT NULL DEFAULT '',announcement_enabled BOOLEAN NOT NULL DEFAULT false,
  announcement_minutes INTEGER NOT NULL DEFAULT 15,announcement_message TEXT NOT NULL DEFAULT '',reconnect_ms INTEGER NOT NULL DEFAULT 15000,region_recovery_ms INTEGER NOT NULL DEFAULT 90000,
  last_agent_seen TIMESTAMPTZ,last_phase TEXT NOT NULL DEFAULT 'unknown',last_reason TEXT NOT NULL DEFAULT '',last_online BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
 )`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS region_recovery_ms INTEGER NOT NULL DEFAULT 90000`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS last_region TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS region_home_url TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS region_secondary_url TEXT NOT NULL DEFAULT ''`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS region_cycle_enabled BOOLEAN NOT NULL DEFAULT FALSE`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS region_cycle_minutes INTEGER NOT NULL DEFAULT 10`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS last_region_cycle_at TIMESTAMPTZ`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS last_region_cycle_slot INTEGER NOT NULL DEFAULT 0`);
  await q(`ALTER TABLE bots ADD COLUMN IF NOT EXISTS avatar_uuid TEXT NOT NULL DEFAULT ''`);
  await q(
    `CREATE TABLE IF NOT EXISTS bot_templates(id BIGSERIAL PRIMARY KEY,name TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',settings JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  );
  await q(
    `CREATE TABLE IF NOT EXISTS master_admin_settings(id INTEGER PRIMARY KEY DEFAULT 1,mode TEXT NOT NULL DEFAULT 'global-local',global_enabled BOOLEAN NOT NULL DEFAULT TRUE,local_enabled BOOLEAN NOT NULL DEFAULT TRUE,updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  );
  await q(`INSERT INTO master_admin_settings(id) VALUES(1) ON CONFLICT(id) DO NOTHING`);
  await q(
    `CREATE TABLE IF NOT EXISTS master_admin_audit(id BIGSERIAL PRIMARY KEY,scope TEXT NOT NULL,bot_ids JSONB NOT NULL DEFAULT '[]',action TEXT NOT NULL,details JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  );
  await q(
    `CREATE TABLE IF NOT EXISTS agents(id BIGSERIAL PRIMARY KEY,agent_key TEXT UNIQUE NOT NULL,name TEXT NOT NULL DEFAULT '',agent_url TEXT NOT NULL DEFAULT '',agent_secret_enc TEXT NOT NULL DEFAULT '',approved BOOLEAN NOT NULL DEFAULT false,last_seen TIMESTAMPTZ,status JSONB NOT NULL DEFAULT '{}',created_at TIMESTAMPTZ NOT NULL DEFAULT now(),updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  );
  await q(
    `ALTER TABLE bots ADD COLUMN IF NOT EXISTS agent_id BIGINT REFERENCES agents(id) ON DELETE SET NULL`,
  );
  await q(`CREATE UNIQUE INDEX IF NOT EXISTS one_bot_per_agent ON bots(agent_id) WHERE agent_id IS NOT NULL`);
  await q(
    `CREATE TABLE IF NOT EXISTS bot_logs(id BIGSERIAL PRIMARY KEY,bot_id BIGINT REFERENCES bots(id) ON DELETE CASCADE,line TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
  );
}
function pub(r) {
  if (!r) return null;
  return {
    id: Number(r.id),
    agentId: r.agent_id ? Number(r.agent_id) : null,
    name: r.name,
    firstName: r.first_name,
    lastName: r.last_name,
    password: '********',
    start: r.start_location,
    desiredOnline: r.desired_online,
    agentUrl: r.agent_url,
    agentSecret: '********',
    group: {
      defaultGroupID: r.default_group_id,
      defaultRoleID: r.default_role_id,
      defaultRoleName: r.default_role_name,
    },
    home: {
      url: r.home_url,
      objectUUID: r.home_object_uuid,
      autoSit: r.auto_sit,
      autoGoHome: r.auto_go_home,
    },
    features: {
      autoAcceptGroups: r.auto_accept_groups,
      allowTeleportLinks: r.allow_teleport_links,
      allowRlv: r.allow_rlv,
      onlyAllowedAdmins: r.only_allowed_admins,
      welcomeEnabled: r.welcome_enabled,
      welcomeMessage: r.welcome_message,
      localAnnouncementEnabled: r.announcement_enabled,
      announcementMinutes: r.announcement_minutes,
      announcementMessage: r.announcement_message,
      reconnectMs: r.reconnect_ms,
      regionRecoveryMs: r.region_recovery_ms,
    },
    security: { allowedAdminNames: r.admin_names || [], allowedAdminUUIDs: r.admin_uuids || [] },
    runtime: {
      lastAgentSeen: r.last_agent_seen,
      lastPhase: r.last_phase,
      lastReason: r.last_reason,
      lastOnline: r.last_online,
      lastRegion: r.last_region || '',
    },
    regionHomeUrl: r.region_home_url || '',
    regionSecondaryUrl: r.region_secondary_url || '',
    regionCycleEnabled: !!r.region_cycle_enabled,
    regionCycleMinutes: Number(r.region_cycle_minutes || 10),
    lastRegionCycleAt: r.last_region_cycle_at || null,
    avatarUUID: r.avatar_uuid || '',
    username: [r.first_name, r.last_name].filter(Boolean).join(' '),
  };
}
async function cfg(r) {
  const b = pub(r);
  b.bot = {
    firstName: r.first_name,
    lastName: r.last_name,
    password: decrypt(r.sl_password_enc),
    start: r.start_location,
  };
  b.agentSecret = decrypt(r.agent_secret_enc);
  if (r.agent_id) {
    const a = (await q('SELECT * FROM agents WHERE id=$1', [r.agent_id])).rows[0];
    if (a && a.approved) {
      b.agentUrl = a.agent_url;
      b.agentSecret = decrypt(a.agent_secret_enc);
      b.agentName = a.name || 'Agent ' + a.id;
    }
  }
  delete b.password;
  return b;
}
async function list() {
  return (await q('SELECT * FROM bots ORDER BY id')).rows.map(pub);
}
async function get(id, full = false) {
  const r = (await q('SELECT * FROM bots WHERE id=$1', [id])).rows[0];
  return r && full ? cfg(r) : pub(r);
}
async function findByAgentSecret(secret) {
  const rows = (await q('SELECT * FROM bots ORDER BY id')).rows;
  for (const r of rows) {
    try {
      if (decrypt(r.agent_secret_enc) === String(secret || '')) return cfg(r);
    } catch {}
  }
  return null;
}
function arr(v) {
  return Array.isArray(v) ? v : [];
}
function validateRegions(regions = {}) {
  const home = String(regions.homeUrl || '').trim(),
    secondary = String(regions.secondaryUrl || '').trim();
  const valid = (u) =>
    !u || /^https:\/\/maps\.secondlife\.com\/secondlife\/[^/]+\/\d+\/\d+\/\d+\/?$/i.test(u);
  regions.homeUrl = home;
  regions.secondaryUrl = secondary;
  if (!valid(home) || !valid(secondary)) throw Error('Use SLURLs válidas do Second Life nas regiões.');
  if (
    regions.cycleEnabled &&
    home &&
    home.split('/')[4].toLowerCase() === secondary.split('/')[4]?.toLowerCase()
  )
    throw Error('Selecione duas regiões diferentes.');
  if (regions.cycleEnabled && (!home || !secondary))
    throw Error('Informe a região Home e a segunda região para ativar o ciclo.');
}
async function transaction(fn) {
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    const result = await fn(c.query.bind(c));
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
async function create(d, query) {
  if (d.agentId && !query) return transaction((tx) => create(d, tx));
  const q = query || module.exports.q;
  if (!String(d.bot?.firstName ?? d.firstName ?? '').trim() || !(d.bot?.password ?? d.password))
    throw Error('Informe nome e senha do avatar.');

  validateRegions(d.regions || {});
  const b = d.bot || d,
    f = d.features || {},
    g = d.group || {},
    h = d.home || {},
    s = d.security || {};
  const r = await q(
    `INSERT INTO bots(name,first_name,last_name,sl_password_enc,start_location,desired_online,agent_url,agent_secret_enc,default_group_id,default_role_id,default_role_name,home_url,home_object_uuid,auto_sit,auto_go_home,auto_accept_groups,allow_teleport_links,allow_rlv,only_allowed_admins,admin_names,admin_uuids,welcome_enabled,welcome_message,announcement_enabled,announcement_minutes,announcement_message,reconnect_ms,region_recovery_ms,region_home_url,region_secondary_url,region_cycle_enabled,region_cycle_minutes)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32) RETURNING *`,
    [
      d.name || `${b.firstName || ''} ${b.lastName || ''}`.trim() || 'Novo Bot',
      b.firstName || '',
      b.lastName || '',
      encrypt(b.password || ''),
      b.start || 'last',
      !!d.desiredOnline,
      String(d.agentUrl || '').replace(/\/$/, ''),
      encrypt(d.agentSecret || ''),
      g.defaultGroupID || '',
      g.defaultRoleID || '',
      g.defaultRoleName || '',
      h.url || '',
      h.objectUUID || '',
      !!h.autoSit,
      !!h.autoGoHome,
      f.autoAcceptGroups !== false,
      f.allowTeleportLinks !== false,
      !!f.allowRlv,
      !!f.onlyAllowedAdmins,
      JSON.stringify(arr(s.allowedAdminNames)),
      JSON.stringify(arr(s.allowedAdminUUIDs)),
      !!f.welcomeEnabled,
      f.welcomeMessage || '',
      !!f.localAnnouncementEnabled,
      Number(f.announcementMinutes || 15),
      f.announcementMessage || '',
      Number(f.reconnectMs || 15000),
      Number(f.regionRecoveryMs || 90000),
      String(d.regions?.homeUrl || ''),
      String(d.regions?.secondaryUrl || ''),
      !!d.regions?.cycleEnabled,
      10,
    ],
  );
  if (!d.agentId) return pub(r.rows[0]);
  if (d.agentId) await assignAgent(r.rows[0].id, d.agentId, q);
  return pub((await q('SELECT * FROM bots WHERE id=$1', [r.rows[0].id])).rows[0]);
}
async function update(id, d, query) {
  if ('agentId' in d && !query) return transaction((tx) => update(id, d, tx));
  const q = query || module.exports.q;
  const old = (await q('SELECT * FROM bots WHERE id=$1', [id])).rows[0];
  if (!old) throw new Error('Bot não encontrado');
  if (d.regions) {
    d.regions = {
      homeUrl: old.region_home_url,
      secondaryUrl: old.region_secondary_url,
      cycleEnabled: old.region_cycle_enabled,
      ...d.regions,
    };
    validateRegions(d.regions);
  }
  const b = d.bot || {},
    f = d.features || {},
    g = d.group || {},
    h = d.home || {},
    s = d.security || {};
  const pass = !b.password || b.password === '********' ? old.sl_password_enc : encrypt(b.password);
  const asec = !d.agentSecret || d.agentSecret === '********' ? old.agent_secret_enc : encrypt(d.agentSecret);
  const vals = [
    d.name ?? old.name,
    b.firstName ?? old.first_name,
    b.lastName ?? old.last_name,
    pass,
    b.start ?? old.start_location,
    d.agentUrl ? String(d.agentUrl).replace(/\/$/, '') : old.agent_url,
    asec,
    g.defaultGroupID ?? old.default_group_id,
    g.defaultRoleID ?? old.default_role_id,
    g.defaultRoleName ?? old.default_role_name,
    h.url ?? old.home_url,
    h.objectUUID ?? old.home_object_uuid,
    h.autoSit ?? old.auto_sit,
    h.autoGoHome ?? old.auto_go_home,
    f.autoAcceptGroups ?? old.auto_accept_groups,
    f.allowTeleportLinks ?? old.allow_teleport_links,
    f.allowRlv ?? old.allow_rlv,
    f.onlyAllowedAdmins ?? old.only_allowed_admins,
    JSON.stringify(s.allowedAdminNames ?? old.admin_names),
    JSON.stringify(s.allowedAdminUUIDs ?? old.admin_uuids),
    f.welcomeEnabled ?? old.welcome_enabled,
    f.welcomeMessage ?? old.welcome_message,
    f.localAnnouncementEnabled ?? old.announcement_enabled,
    Number(f.announcementMinutes ?? old.announcement_minutes),
    f.announcementMessage ?? old.announcement_message,
    Number(f.reconnectMs ?? old.reconnect_ms),
    Number(f.regionRecoveryMs ?? old.region_recovery_ms ?? 90000),
    String(d.regions?.homeUrl ?? old.region_home_url ?? ''),
    String(d.regions?.secondaryUrl ?? old.region_secondary_url ?? ''),
    d.regions?.cycleEnabled ?? old.region_cycle_enabled,
    id,
  ];
  const r = await q(
    `UPDATE bots SET name=$1,first_name=$2,last_name=$3,sl_password_enc=$4,start_location=$5,agent_url=$6,agent_secret_enc=$7,default_group_id=$8,default_role_id=$9,default_role_name=$10,home_url=$11,home_object_uuid=$12,auto_sit=$13,auto_go_home=$14,auto_accept_groups=$15,allow_teleport_links=$16,allow_rlv=$17,only_allowed_admins=$18,admin_names=$19,admin_uuids=$20,welcome_enabled=$21,welcome_message=$22,announcement_enabled=$23,announcement_minutes=$24,announcement_message=$25,reconnect_ms=$26,region_recovery_ms=$27,region_home_url=$28,region_secondary_url=$29,region_cycle_enabled=$30,last_region_cycle_at=CASE WHEN region_home_url<>$28 OR region_secondary_url<>$29 OR region_cycle_enabled<>$30 THEN NULL ELSE last_region_cycle_at END,updated_at=now() WHERE id=$31 RETURNING *`,
    vals,
  );
  if (!Object.prototype.hasOwnProperty.call(d, 'agentId')) return pub(r.rows[0]);
  await assignAgent(id, d.agentId || null, q);
  return pub((await q('SELECT * FROM bots WHERE id=$1', [id])).rows[0]);
}
async function del(id) {
  await q(
    `WITH jobs AS (DELETE FROM nexus_group_jobs WHERE bot_id=$1), targets AS (DELETE FROM nexus_group_targets WHERE bot_id=$1), prim AS (UPDATE nexus_invite_prims SET bot_id=NULL,approved=false WHERE bot_id=$1) DELETE FROM bots WHERE id=$1`,
    [id],
  );
}
async function desired(id, v) {
  await q(
    'UPDATE bots SET desired_online=$2,last_region_cycle_at=CASE WHEN desired_online<>$2 THEN NULL ELSE last_region_cycle_at END,updated_at=now() WHERE id=$1',
    [id, !!v],
  );
}
async function heartbeat(id, s) {
  await q(
    `UPDATE bots SET last_agent_seen=now(),last_phase=$2,last_reason=$3,last_online=$4,last_region=CASE WHEN $4 THEN $5 ELSE $6 END,avatar_uuid=CASE WHEN $7<>'' THEN $7 ELSE avatar_uuid END WHERE id=$1`,
    [
      id,
      String(s.phase || 'unknown').slice(0, 80),
      String(s.lastReason || '').slice(0, 500),
      !!s.online,
      String(s.region || '').slice(0, 180),
      '',
      String(s.avatarUUID || s.botUUID || s.uuid || '').slice(0, 64),
    ],
  );
  // Atualiza a mesma coluna consultada pelo Watchdog.
  await q(
    `UPDATE agents SET last_seen=now(),
    status=jsonb_set(jsonb_set(COALESCE(status,'{}'::jsonb),
      '{watchdogExhausted}','false'::jsonb,true),
      '{masterCheck}','"online"'::jsonb,true)
    WHERE id=(SELECT agent_id FROM bots WHERE id=$1)`,
    [id],
  );
}
async function log(id, line) {
  await q('INSERT INTO bot_logs(bot_id,line) VALUES($1,$2)', [id, String(line).slice(0, 4000)]);
  await q(
    `DELETE FROM bot_logs WHERE bot_id=$1 AND id < (SELECT id FROM bot_logs WHERE bot_id=$1 ORDER BY id DESC OFFSET 299 LIMIT 1)`,
    [id],
  );
}
async function logs(id) {
  return (
    await q('SELECT created_at,line FROM bot_logs WHERE bot_id=$1 ORDER BY id DESC LIMIT 150', [id])
  ).rows
    .reverse()
    .map((x) => `[${x.created_at.toISOString()}] ${x.line}`);
}

function agentPub(a) {
  if (!a) return null;
  const st = a.status || {};
  return {
    id: Number(a.id),
    agentKey: a.agent_key,
    name: a.name || `Agent ${a.id}`,
    agentUrl: a.agent_url,
    approved: !!a.approved,
    lastSeen: a.last_seen,
    status: st,
    checkStatus: st.masterCheck || 'unknown',
    lastCheck: st.masterCheckedAt || null,
  };
}
async function registerAgent(d) {
  const key = String(d.agentKey || '').trim();
  if (!key) throw new Error('agentKey ausente');
  const url = String(d.agentUrl || '').replace(/\/$/, '');
  let a = (await q('SELECT * FROM agents WHERE agent_key=$1', [key])).rows[0];
  if (!a) {
    a = (
      await q(
        `INSERT INTO agents(agent_key,name,agent_url,last_seen,status) VALUES($1,$2,$3,now(),$4) RETURNING *`,
        [key, 'Novo Agent', url, JSON.stringify(d.status || {})],
      )
    ).rows[0];
  } else {
    a = (
      await q(
        `UPDATE agents SET agent_url=CASE WHEN $2<>'' THEN $2 ELSE agent_url END,last_seen=now(),status=COALESCE(status,'{}'::jsonb) || $3::jsonb,updated_at=now() WHERE id=$1 RETURNING *`,
        [a.id, url, JSON.stringify(d.status || {})],
      )
    ).rows[0];
  }
  return a;
}
async function listAgents() {
  const rows = (
    await q(
      `SELECT a.*,b.id bot_id,b.name bot_name FROM agents a LEFT JOIN bots b ON b.agent_id=a.id ORDER BY a.id`,
    )
  ).rows;
  return rows.map((a) => ({
    ...agentPub(a),
    botId: a.bot_id ? Number(a.bot_id) : null,
    botName: a.bot_name || '',
  }));
}
async function getAgent(id) {
  return (await q('SELECT * FROM agents WHERE id=$1', [id])).rows[0];
}
async function getAgentByKey(key) {
  return (await q('SELECT * FROM agents WHERE agent_key=$1', [key])).rows[0];
}
async function approveAgent(id, name = '') {
  let a = await getAgent(id);
  if (!a) throw new Error('Agent não encontrado');
  let enc = a.agent_secret_enc;
  if (!enc) {
    const secret = require('crypto').randomBytes(32).toString('hex');
    enc = encrypt(secret);
  }
  a = (
    await q(
      `UPDATE agents SET approved=true,name=CASE WHEN $2<>'' THEN $2 ELSE CASE WHEN name='Novo Agent' THEN 'Agent '||id ELSE name END END,agent_secret_enc=$3,updated_at=now() WHERE id=$1 RETURNING *`,
      [id, String(name || ''), enc],
    )
  ).rows[0];
  return agentPub(a);
}
async function deleteAgent(id) {
  await q('UPDATE bots SET agent_id=NULL WHERE agent_id=$1', [id]);
  await q('DELETE FROM agents WHERE id=$1', [id]);
}
async function assignAgent(botId, agentId, q = module.exports.q) {
  if (!agentId) {
    await q('UPDATE bots SET agent_id=NULL WHERE id=$1', [botId]);
    return;
  }
  const a = (await q('SELECT approved FROM agents WHERE id=$1', [agentId])).rows[0];
  if (!a || !a.approved) throw new Error('Escolha um Agent aprovado.');
  const used = (await q('SELECT id,name FROM bots WHERE agent_id=$1 AND id<>$2', [agentId, botId])).rows[0];
  if (used) throw new Error(`Este Agent já está em uso por ${used.name}.`);
  await q('UPDATE bots SET agent_id=$2 WHERE id=$1', [botId, agentId]);
}

async function updateAgent(id, d = {}) {
  const a = await getAgent(id);
  if (!a) throw new Error('Servidor não encontrado');
  const name = String(d.name ?? a.name).trim() || a.name;
  const url = String(d.agentUrl ?? a.agent_url)
    .trim()
    .replace(/\/$/, '');
  return agentPub(
    (
      await q('UPDATE agents SET name=$2,agent_url=$3,updated_at=now() WHERE id=$1 RETURNING *', [
        id,
        name,
        url,
      ])
    ).rows[0],
  );
}
async function setAgentCheck(id, checkStatus, extra = {}) {
  const a = await getAgent(id);
  if (!a) return null;
  const st = {
    ...(a.status || {}),
    ...extra,
    masterCheck: String(checkStatus || 'unknown'),
    masterCheckedAt: new Date().toISOString(),
  };
  return agentPub(
    (
      await q('UPDATE agents SET status=$2,updated_at=now() WHERE id=$1 RETURNING *', [
        id,
        JSON.stringify(st),
      ])
    ).rows[0],
  );
}
async function freeAgentForBot(botId) {
  await q('UPDATE bots SET agent_id=NULL WHERE id=$1', [botId]);
}
async function firstFreeOnlineAgent() {
  const rows = (
    await q(
      `SELECT a.* FROM agents a LEFT JOIN bots b ON b.agent_id=a.id WHERE a.approved=true AND b.id IS NULL ORDER BY a.id`,
    )
  ).rows;
  for (const a of rows) {
    const st = a.status || {};
    if (st.masterCheck === 'online') return a;
  }
  return null;
}

async function agentRuntime(agentKey) {
  const a = await getAgentByKey(agentKey);
  if (!a) return null;
  const out = { ...agentPub(a), agentSecret: a.approved ? decrypt(a.agent_secret_enc) : '' };
  if (a.approved) {
    const b = (await q('SELECT * FROM bots WHERE agent_id=$1 LIMIT 1', [a.id])).rows[0];
    if (b) {
      out.botId = Number(b.id);
      out.desiredOnline = !!b.desired_online;
      out.config = await cfg(b);
    }
  }
  return out;
}

async function stats() {
  const a = (await q('SELECT COUNT(*)::int AS bots FROM bots')).rows[0];
  const l = (
    await q(
      'SELECT COUNT(*)::int AS logs, MIN(created_at) AS oldest, MAX(created_at) AS newest FROM bot_logs',
    )
  ).rows[0];
  return { bots: a.bots, logs: l.logs, oldest: l.oldest, newest: l.newest };
}
async function cleanupLogs(days = 30) {
  const d = Math.max(1, Math.min(3650, Number(days || 30)));
  const r = await q(`DELETE FROM bot_logs WHERE created_at < now() - ($1::text || ' days')::interval`, [
    String(d),
  ]);
  return { deleted: r.rowCount, days: d };
}
const scheduleColumns = {
  bot_routes: 'bot_id time_hhmm destination enabled last_run_day auto_sit object_uuid',
  nexus_group_targets: 'bot_id group_id label',
  nexus_group_jobs:
    'bot_id group_id mode subject message frequency time_hhmm enabled last_run_key last_result last_attempt_at',
};
async function exportBackup() {
  return transaction(async (q) => {
    await q('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const rows = (await q('SELECT * FROM bots ORDER BY id')).rows;
    const bots = rows.map((r) => {
      const x = { ...r };
      x.sl_password = decrypt(r.sl_password_enc);
      x.agent_secret = decrypt(r.agent_secret_enc);
      delete x.sl_password_enc;
      delete x.agent_secret_enc;
      return x;
    });
    const agents = (await q('SELECT * FROM agents ORDER BY id')).rows.map((a) => ({
      ...a,
      agent_secret: a.agent_secret_enc ? decrypt(a.agent_secret_enc) : '',
      agent_secret_enc: undefined,
    }));
    const templates = (await q('SELECT * FROM bot_templates ORDER BY id')).rows;
    const admin = (await q('SELECT * FROM master_admin_settings WHERE id=1')).rows[0] || null;
    const schedules = {};
    for (const table of Object.keys(scheduleColumns))
      schedules[table] = (await q('SELECT * FROM ' + table + ' WHERE bot_id IN (SELECT id FROM bots)')).rows;
    return {
      version: 6,
      schedules,
      createdAt: new Date().toISOString(),
      portable: true,
      bots,
      agents,
      templates,
      admin,
    };
  });
}
async function restoreBackup(data) {
  if (!data || !Array.isArray(data.bots)) throw new Error('Backup inválido.');
  const c = await pool.connect();
  try {
    await c.query('BEGIN');
    await c.query('DELETE FROM bot_logs');
    await c.query('DELETE FROM nexus_group_jobs');
    await c.query('DELETE FROM nexus_group_targets');
    await c.query('UPDATE nexus_invite_prims SET approved=false,bot_id=NULL WHERE bot_id IS NOT NULL');
    await c.query('DELETE FROM bots');
    await c.query('DELETE FROM agents');
    await c.query('DELETE FROM bot_templates');
    for (const src of data.agents || []) {
      const a = { ...src };
      if ('agent_secret' in a) {
        a.agent_secret_enc = encrypt(a.agent_secret || '');
        delete a.agent_secret;
      }
      delete a.agent_secret_enc_legacy;
      const allowedA = new Set([
        'id',
        'agent_key',
        'name',
        'agent_url',
        'agent_secret_enc',
        'approved',
        'last_seen',
        'status',
        'created_at',
        'updated_at',
      ]);
      const cols = Object.keys(a).filter((k) => allowedA.has(k) && a[k] !== undefined);
      const vals = cols.map((k) => (k === 'status' ? JSON.stringify(a[k] || {}) : a[k]));
      const ps = cols.map((_, i) => '$' + (i + 1));
      if (cols.length) await c.query(`INSERT INTO agents(${cols.join(',')}) VALUES(${ps.join(',')})`, vals);
    }
    for (const src of data.bots) {
      const b = { ...src };
      if ('sl_password' in b) {
        b.sl_password_enc = encrypt(b.sl_password || '');
        delete b.sl_password;
      }
      if ('agent_secret' in b) {
        b.agent_secret_enc = encrypt(b.agent_secret || '');
        delete b.agent_secret;
      }
      const allowed = new Set([
        'id',
        'name',
        'first_name',
        'last_name',
        'sl_password_enc',
        'start_location',
        'desired_online',
        'agent_url',
        'agent_secret_enc',
        'default_group_id',
        'default_role_id',
        'default_role_name',
        'home_url',
        'home_object_uuid',
        'auto_sit',
        'auto_go_home',
        'auto_accept_groups',
        'allow_teleport_links',
        'allow_rlv',
        'only_allowed_admins',
        'admin_names',
        'admin_uuids',
        'welcome_enabled',
        'welcome_message',
        'announcement_enabled',
        'announcement_minutes',
        'announcement_message',
        'reconnect_ms',
        'region_recovery_ms',
        'last_agent_seen',
        'last_phase',
        'last_reason',
        'last_online',
        'last_region',
        'region_home_url',
        'region_secondary_url',
        'region_cycle_enabled',
        'region_cycle_minutes',
        'last_region_cycle_at',
        'last_region_cycle_slot',
        'avatar_uuid',
        'created_at',
        'updated_at',
        'agent_id',
      ]);
      if (b.admin_names !== undefined)
        b.admin_names = JSON.stringify(Array.isArray(b.admin_names) ? b.admin_names : []);
      if (b.admin_uuids !== undefined)
        b.admin_uuids = JSON.stringify(Array.isArray(b.admin_uuids) ? b.admin_uuids : []);
      const cols = Object.keys(b).filter((k) => allowed.has(k));
      const vals = cols.map((k) => b[k]);
      const ps = cols.map((_, i) => '$' + (i + 1));
      await c.query(`INSERT INTO bots(${cols.join(',')}) VALUES(${ps.join(',')})`, vals);
    }
    for (const [table, names] of Object.entries(scheduleColumns)) {
      const cols = names.split(' ');
      for (const row of data.schedules?.[table] || []) {
        if (!data.bots.some((b) => String(b.id) === String(row.bot_id))) throw Error('Agenda sem bot');
        await c.query(
          'INSERT INTO ' +
            table +
            '(' +
            cols.join(',') +
            ') VALUES(' +
            cols.map((_, i) => '$' + (i + 1)).join(',') +
            ')',
          cols.map((k) => row[k]),
        );
      }
    }
    for (const t of data.templates || []) {
      await c.query('INSERT INTO bot_templates(name,description,settings) VALUES($1,$2,$3)', [
        String(t.name || 'Modelo restaurado'),
        String(t.description || ''),
        JSON.stringify(cleanTemplateSettings(t.settings || {})),
      ]);
    }
    if (data.admin) {
      await c.query(
        'UPDATE master_admin_settings SET mode=$1,global_enabled=$2,local_enabled=$3,updated_at=now() WHERE id=1',
        [
          data.admin.mode || 'global-local',
          data.admin.global_enabled !== false,
          data.admin.local_enabled !== false,
        ],
      );
    }
    await c.query(
      `SELECT setval(pg_get_serial_sequence('bots','id'), COALESCE((SELECT MAX(id) FROM bots),1), true)`,
    );
    await c.query(
      `SELECT setval(pg_get_serial_sequence('agents','id'), COALESCE((SELECT MAX(id) FROM agents),1), true)`,
    );
    await c.query('COMMIT');
    return { restored: data.bots.length };
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}

async function initRoutes() {
  await q('CREATE INDEX IF NOT EXISTS bot_logs_recent ON bot_logs(bot_id,id DESC)');
  await q('CREATE INDEX IF NOT EXISTS bot_logs_cleanup ON bot_logs(created_at)');
  await q(
    'CREATE INDEX IF NOT EXISTS cycle_due ON bots(last_region_cycle_at) WHERE desired_online AND region_cycle_enabled',
  );
  await q(
    `CREATE TABLE IF NOT EXISTS bot_routes (id BIGSERIAL PRIMARY KEY, bot_id INTEGER NOT NULL REFERENCES bots(id) ON DELETE CASCADE, time_hhmm VARCHAR(5) NOT NULL, destination TEXT NOT NULL, enabled BOOLEAN NOT NULL DEFAULT TRUE, last_run_day TEXT, created_at TIMESTAMPTZ DEFAULT now())`,
  );
  await q('ALTER TABLE bot_routes ADD COLUMN IF NOT EXISTS auto_sit BOOLEAN NOT NULL DEFAULT FALSE');
  await q("ALTER TABLE bot_routes ADD COLUMN IF NOT EXISTS object_uuid TEXT NOT NULL DEFAULT ''");
}
async function routes(botId) {
  return (
    await q(
      `SELECT id,time_hhmm AS time,destination,enabled,auto_sit AS "autoSit",object_uuid AS "objectUUID" FROM bot_routes WHERE bot_id=$1 ORDER BY time_hhmm,id`,
      [botId],
    )
  ).rows;
}
async function addRoute(botId, time, destination, autoSit = false, objectUUID = '') {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('Horário inválido');
  if (!/^https:\/\/maps\.secondlife\.com\/secondlife\/[^/]+\/\d+\/\d+\/\d+\/?$/i.test(destination))
    throw Error('Use uma SLURL https://maps.secondlife.com/secondlife/Regiao/128/128/25');
  if (autoSit && !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(objectUUID))
    throw Error('UUID inválido');
  await q(
    'INSERT INTO bot_routes(bot_id,time_hhmm,destination,auto_sit,object_uuid) VALUES($1,$2,$3,$4,$5)',
    [botId, time, destination, !!autoSit, autoSit ? objectUUID : ''],
  );
}
async function deleteRoute(botId, id) {
  await q('DELETE FROM bot_routes WHERE id=$1 AND bot_id=$2', [id, botId]);
}

function cleanTemplateSettings(input = {}) {
  const x = {};
  const keys = {
    group: 'defaultGroupID defaultRoleID defaultRoleName',
    home: 'url objectUUID autoSit autoGoHome',
    features:
      'autoAcceptGroups allowTeleportLinks allowRlv onlyAllowedAdmins welcomeEnabled welcomeMessage localAnnouncementEnabled announcementMinutes announcementMessage reconnectMs regionRecoveryMs',
    security: 'allowedAdminNames allowedAdminUUIDs',
    regions: 'homeUrl secondaryUrl cycleEnabled',
  };
  for (const [section, names] of Object.entries(keys)) {
    if (!input?.[section]) continue;
    x[section] = {};
    for (const key of names.split(' ')) {
      const v = input[section][key];
      if (section === 'security') {
        if (Array.isArray(v)) x[section][key] = v.filter((t) => typeof t === 'string');
      } else if (['string', 'number', 'boolean'].includes(typeof v)) x[section][key] = v;
    }
  }
  if (x.regions) validateRegions(x.regions);
  return x;
}
async function listTemplates() {
  return (
    await q('SELECT id,name,description,settings,created_at,updated_at FROM bot_templates ORDER BY name,id')
  ).rows.map((x) => ({ ...x, id: Number(x.id) }));
}
async function createTemplate(d = {}) {
  const name = String(d.name || '').trim();
  if (!name) throw Error('Nome do modelo obrigatório');
  const settings = cleanTemplateSettings(d.settings || {});
  const r = await q('INSERT INTO bot_templates(name,description,settings) VALUES($1,$2,$3) RETURNING *', [
    name,
    String(d.description || ''),
    JSON.stringify(settings),
  ]);
  return { ...r.rows[0], id: Number(r.rows[0].id) };
}
async function updateTemplate(id, d = {}) {
  const old = (await q('SELECT * FROM bot_templates WHERE id=$1', [id])).rows[0];
  if (!old) throw Error('Modelo não encontrado');
  const name = String(d.name ?? old.name).trim();
  if (!name) throw Error('Nome do modelo obrigatório');
  const settings = Object.prototype.hasOwnProperty.call(d, 'settings')
    ? cleanTemplateSettings(d.settings)
    : old.settings;
  const r = await q(
    'UPDATE bot_templates SET name=$2,description=$3,settings=$4,updated_at=now() WHERE id=$1 RETURNING *',
    [id, name, String(d.description ?? old.description), JSON.stringify(settings)],
  );
  return { ...r.rows[0], id: Number(r.rows[0].id) };
}
async function deleteTemplate(id) {
  await q('DELETE FROM bot_templates WHERE id=$1', [id]);
}
async function duplicateTemplate(id, name) {
  const old = (await q('SELECT * FROM bot_templates WHERE id=$1', [id])).rows[0];
  if (!old) throw Error('Modelo não encontrado');
  return createTemplate({
    name: name || `${old.name} (cópia)`,
    description: old.description,
    settings: old.settings,
  });
}
async function getAdminSettings() {
  return (
    await q(
      'SELECT mode,global_enabled AS "globalEnabled",local_enabled AS "localEnabled",updated_at AS "updatedAt" FROM master_admin_settings WHERE id=1',
    )
  ).rows[0];
}
async function updateAdminSettings(d = {}) {
  const mode = d.mode === 'global-local' ? 'global-local' : 'global-local';
  const r = await q(
    'UPDATE master_admin_settings SET mode=$1,global_enabled=$2,local_enabled=$3,updated_at=now() WHERE id=1 RETURNING mode,global_enabled AS "globalEnabled",local_enabled AS "localEnabled",updated_at AS "updatedAt"',
    [mode, d.globalEnabled !== false, d.localEnabled !== false],
  );
  return r.rows[0];
}
async function auditAdmin(scope, botIds, action, details = {}) {
  await q('INSERT INTO master_admin_audit(scope,bot_ids,action,details) VALUES($1,$2,$3,$4)', [
    scope,
    JSON.stringify(botIds || []),
    String(action),
    JSON.stringify(details || {}),
  ]);
}
async function adminAudit(limit = 100) {
  return (
    await q(
      'SELECT id,scope,bot_ids AS "botIds",action,details,created_at AS "createdAt" FROM master_admin_audit ORDER BY id DESC LIMIT $1',
      [Math.max(1, Math.min(500, Number(limit) || 100))],
    )
  ).rows;
}
async function markRegionCycle(id) {
  await q('UPDATE bots SET last_region_cycle_at=now() WHERE id=$1', [id]);
}

async function heartbeatBot(key, id, secret) {
  const {
    rows: [row],
  } = await q(
    `SELECT b.desired_online,a.agent_secret_enc
 FROM agents a JOIN bots b ON b.agent_id=a.id
 WHERE a.agent_key=$1 AND a.approved AND b.id=$2`,
    [key, id],
  );
  if (!row || !secret || decrypt(row.agent_secret_enc) !== secret) return null;
  return { id, desiredOnline: row.desired_online };
}
module.exports = {
  heartbeatBot,
  close: () => pool.end(),
  initRoutes,
  routes,
  addRoute,
  deleteRoute,
  init,
  list,
  get,
  findByAgentSecret,
  create,
  update,
  del,
  desired,
  heartbeat,
  log,
  logs,
  registerAgent,
  listAgents,
  getAgent,
  getAgentByKey,
  approveAgent,
  deleteAgent,
  assignAgent,
  updateAgent,
  setAgentCheck,
  freeAgentForBot,
  firstFreeOnlineAgent,
  agentRuntime,
  stats,
  cleanupLogs,
  exportBackup,
  restoreBackup,
  listTemplates,
  createTemplate,
  updateTemplate,
  deleteTemplate,
  duplicateTemplate,
  getAdminSettings,
  updateAdminSettings,
  auditAdmin,
  adminAudit,
  markRegionCycle,
  q,
};

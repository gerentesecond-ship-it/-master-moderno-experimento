# NEXUS MASTER — Master Moderno

Painel de gerenciamento de bots/avatares Second Life, com Agents independentes, monitoramento por heartbeat, watchdog, rotas programadas, publicação de grupos, backups criptografados e interface web.

## Novidades nesta revisão
- Mantidos os módulos existentes: Agents, watchdog, NEXUS PRO, convites, publicação de grupos, rotas, logs e backup.
- Modelos reutilizáveis de bots: criar, duplicar, excluir e criar bots a partir de um modelo.
- Modelos guardam apenas configurações. Nome/identidade do avatar e senha devem ser informados novamente para cada bot.
- Dois destinos por bot: região Home e segunda região.
- Alternância automática entre as duas regiões a cada **10 minutos**, quando habilitada. O Agent precisa implementar `POST /teleport` e aceitar SLURLs `maps.secondlife.com`.
- Administração global-local: global aplica comandos a todos os bots; local aplica a bots selecionados e respeita os bloqueios globais.
- Histórico de ações administrativas.
- Correção de contraste e navegação lateral rolável para evitar texto invisível e menu cortado.
- Migrações SQL executadas pelo `db.init()` ao iniciar.

## Requisitos
- Node.js 18 ou superior
- PostgreSQL
- Serviço Agent compatível com a API usada pelo Master

## Instalação local
1. Copie `.env.example` para `.env`.
2. Preencha `DATABASE_URL`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `DATA_ENCRYPTION_KEY` e `AGENT_POOL_TOKEN`.
3. Instale e inicie:

```bash
npm ci
npm start
```

Abra `http://localhost:10000`.

## Variáveis de ambiente principais
- `DATABASE_URL`: conexão PostgreSQL.
- `ADMIN_PASSWORD`: senha do painel (não use senha padrão).
- `SESSION_SECRET`: segredo aleatório longo para sessões.
- `DATA_ENCRYPTION_KEY`: chave longa usada para criptografar senhas e segredos armazenados.
- `PORT`: porta HTTP (padrão 10000).
- `NODE_ENV=production`: ativa validação obrigatória de segredos.
- `BOT_TIMEZONE`: fuso horário do agendador (padrão `America/Sao_Paulo`).
- `LOG_RETENTION_DAYS`: retenção de logs.

## Deploy no Render
- Crie/atualize um Web Service apontando para este repositório.
- Build Command: `npm ci`
- Start Command: `npm start`
- Configure as variáveis obrigatórias acima no painel do Render.
- Não envie `.env`, `agents.json` com segredos, tokens ou backups para um repositório público.

## Testes
Execute `npm test` para validar sintaxe dos módulos principais. Isso não substitui teste de integração com PostgreSQL, Render ou Second Life.

## Limitações importantes
- O Master envia o comando de teleporte/ciclo ao Agent; a execução no mundo depende do Agent conectado e de ele implementar a rota `/teleport`.
- A resposta HTTP do Agent confirma o aceite do comando, não necessariamente que o avatar chegou à região.
- A alternância de regiões só funciona se as duas SLURLs forem válidas e se o bot estiver online.
- A integração com prim e o envio de convites dependem das configurações e scripts LSL já existentes.
- Teste em ambiente de staging antes de atualizar a instância de produção.

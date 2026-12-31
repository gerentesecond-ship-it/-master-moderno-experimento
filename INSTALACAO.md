# Instalação e atualização

1. Faça backup do banco atual e do sistema antes de atualizar.
2. Faça upload do conteúdo deste pacote para o repositório GitHub.
3. No Render, confirme as variáveis `DATABASE_URL`, `ADMIN_PASSWORD`, `SESSION_SECRET`, `DATA_ENCRYPTION_KEY` e `AGENT_POOL_TOKEN`.
4. Faça deploy com `npm ci` e `npm start`.
5. Ao iniciar, o Master cria as tabelas e adiciona as colunas novas sem apagar os bots existentes.
6. Abra o painel, entre em **Modelos de bots** para criar modelos e em **Administração** para configurar o modo global-local.
7. Edite cada bot e informe as SLURLs Home e secundária antes de habilitar o ciclo de 10 minutos.

## Segurança
- Não publique `.env`, tokens do GitHub, senhas de Second Life, chaves, arquivos `.slbackup` ou dumps do banco.
- `DATA_ENCRYPTION_KEY` precisa permanecer estável. Se for alterada sem migrar os dados, os segredos criptografados existentes não poderão ser descriptografados.
- Teste o ciclo de regiões em um bot de teste antes de ativar em vários bots.

## Rollback
Se precisar voltar à versão anterior, restaure o backup do banco e publique o commit anterior. Não apague tabelas manualmente.

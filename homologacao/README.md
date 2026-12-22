# Veli · Homologação de Faturamento

Branch permanente `infra/homologacao-veli`. **Não mesclar em main nem promover para produção.** O vercel.json desta branch usa exclusivamente o export estático e bloqueia builds Vercel fora de Preview. Não há mudanças no workflow de main. Para validar uma revisão, integrar apenas a revisão desejada **nesta branch**, revisar a lista de módulos copiados e os contratos dos fixtures, testar e publicar a branch. A URL de branch acompanha o último deploy bem-sucedido. Em caso de regressão, reverta o commit nesta branch e valide novamente.

Abra /billing pelo alias da branch. Se aparecer a proteção da Vercel, entre com a conta que tem acesso ao projeto veli-backoffice. Não digite credenciais da escola. Selecione Conciliado, A conciliar ou Sem movimento. O caso conciliado tem duas vendas sintéticas de R$ 100,00, R$ 7,00 de processamento e R$ 2,67 de tarifa avulsa. Confira R$ 190,33 no caixa, abra a lista e um recebimento. Datas simulam hoje em UTC. Filtros e sincronização usam exemplos locais. Não há gravação, autenticação real, webhooks, e-mails, Meta, persistência ou acesso a gateways.

## Reproduzir

Em checkout limpo, Node 24, execute npm ci e node homologacao/build.mjs. Sirva apenas build/out com resolução de URLs sem extensão para .html e os cabeçalhos de vercel.json. Execute npx playwright install chromium e node homologacao/smoke.mjs http://127.0.0.1:3125 (substitua a origem se necessário). Para usar Chromium instalado, defina CHROMIUM. O teste espera acesso direto sem login da Vercel. Use checkout separado para o build normal da aplicação.

## Próxima etapa integrada

1. Provisionar após confirmar recursos e custos uma aplicação Django separada do deploy de main do veli-backend. Usar banco vazio, usuários de teste, cache e mídia isolados. Negar rede para produção e saídas externas por padrão. Manter workers de e-mail, Meta e integrações desligados.
2. Em settings exclusivos da homologação definir ALLOWED_HOSTS da API e CORS_ALLOWED_ORIGINS e CSRF_TRUSTED_ORIGINS com origens HTTPS exatas. Não alterar as listas de produção. No backoffice integrado configurar NEXT_PUBLIC_API_URL, NEXTAUTH_URL e segredo exclusivo. Testar login e refresh em /dashboard/auth/ e callback /api/auth/callback/credentials, logout e recusa de sessões cruzadas.
3. No veli-site configurar API_URL e NEXT_PUBLIC_API_URL explicitamente para evitar o fallback para produção. Isolar login /student-portal/auth/login/, cookies, checkout, callbacks e redirecionamentos. Confirmar o repositório do portal do aluno antes de habilitar essa origem.
4. Usar apenas Stripe test, AbacatePay em modo de teste e Asaas sandbox com contas e assinaturas de teste separadas. Se algum modo não estiver disponível, manter o respectivo adaptador simulado. Registrar exclusivamente no sandbox os destinos /webhooks/stripe/, /webhooks/abacatepay/ e /webhooks/asaas/ da nova API. Validar assinatura, idempotência, conciliação e rejeição de eventos live. Conferir ausência de tráfego para produção e de dados pessoais antes de liberar acesso.

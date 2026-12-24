# Nosso Carrinho

Lista de compras compartilhada por link, com notificações no celular quando alguém
adiciona ou compra um item.

- `public/` — o app (tela, ícones, service worker)
- `public/regras.js` — regras da lista, usadas pelo app e pelo servidor
- Cada item tem `plano`: verdadeiro para os Planejados, que não têm mês
- `src/worker.js` — servidor: guarda cada lista e avisa os celulares
- `src/push.js` — envio das notificações (Web Push)

Não precisa de chave nem de configuração: as chaves das notificações são criadas
sozinhas em cada lista. Quem tem o link entra, com ou sem conta, a não ser que o dono
tranque a lista: aí só entram contas convidadas (`src/conta.js`).

Cloudflare: Import a repository, nome `compras`, Build command vazio,
Deploy command `npx wrangler deploy`.

Ao publicar uma mudança, suba o número em `public/versao.json`, `VERSAO` (`public/app.js`) e `C` (`public/sw.js`):
quem está com o app aberto vê o botão Atualizar.

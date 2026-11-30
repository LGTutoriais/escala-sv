# Interfaces da Escala de Serviço

Workspace Angular com duas aplicações que compartilham tipos e estilos:

- `projects/viewer` — tela da tropa, servida na porta 80, sem login.
- `projects/admin` — gerência da escala, servida em `/admin` na porta do site, com login.
- `projects/shared` — tipos da API, formatação de datas e o sistema visual.

A documentação do projeto está no [README da raiz](../README.md).

```bash
npm install
npx ng serve viewer --port 4200
npx ng serve admin  --port 4300
npx ng build viewer --configuration production
npx ng build admin  --configuration production
```

O `nginx.conf` deste diretório é o que serve as duas aplicações em produção.

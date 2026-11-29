# 📊 Mestre do Jogo — O Centro de Comando (Dashboard Analytics e Controle de Custos)

SaaS com **Google Gemini** que agora tem um **Centro de Comando** secreto. Com **RBAC** (Role-Based Access Control), só administradores acessam o **Dashboard**, que mostra quantos **tokens** a IA gastou (tokens = dinheiro na nuvem), por dia, por origem e por horário, calculados pelo **MongoDB Aggregation Pipeline** e desenhados com **Chart.js**. O gráfico sobe sozinho em tempo real via **WebSocket**.

O sistema mantém tudo das Sprints anteriores: **Sala Pública em tempo real** com o 🤖 Moderador Gemini, login com **bcrypt + JWT**, jogo de charadas com **XP e Ranking**, **RAG** com documentos PDF/TXT, **visão** de imagens com **Cloudinary**, **Function Calling** (clima e moedas), **MongoDB Atlas** e **Health Check**.

Projeto da disciplina **Serviços em Nuvem** — IFPR Campus Assis Chateaubriand.

## 🔗 Links

| | |
|---|---|
| 🌐 Aplicação (Vercel) | _adicionar após o deploy_ |
| ⚙️ API (Render) | _adicionar após o deploy_ |
| 🩺 Health Check | _URL do Render_ + `/api/health` |

## 📊 Centro de Comando (Sprint 8)

### RBAC: o Crachá de Diretor
- `models/Usuario.js` tem `role: { type: String, default: "user" }`. Todo cadastro novo nasce como `user`.
- Para virar administrador, mude o `role` do seu usuário para `admin` **direto no MongoDB Atlas** (Browse Collections → `usuarios`).
- O `role` vai dentro do Token JWT. Se o papel mudar no banco, a rota `/api/auth/perfil` devolve um token novo, então basta recarregar a página (F5).
- `middlewares/apenasAdmin.js`: se `req.usuario.role` for `"admin"`, chama `next()`; senão, responde **403 Forbidden**.

### Telemetria de tokens
Cada chamada ao Gemini devolve `result.response.usageMetadata.totalTokenCount`. Esse valor é salvo em `tokensGastos`:

| Onde a IA responde | Onde o gasto fica salvo |
|---|---|
| Chat do jogo e imagens (`chatController.js`) | `Mensagem.tokensGastos` (soma de todas as rodadas de Function Calling) |
| Conversar com Documento (`documentController.js`) | `Mensagem.tokensGastos` com `origem: "documento"` |
| Sala Pública (`moderadorService.js`) | `MensagemSala.tokensGastos` |

### Aggregation Pipeline
`GET /api/analytics/tokens` (protegida por `autenticarToken` **e** `apenasAdmin`) faz o MongoDB calcular tudo com `$match`, `$group`, `$sum`, `$unionWith` e `$lookup`, sem baixar as mensagens para o Node.js:

| Campo da resposta | O que é |
|---|---|
| `totais` | tokens totais, mensagens, respostas da IA, média de tokens por resposta, usuários e admins |
| `porDia` | tokens e mensagens por dia (`?dias=7`, até 30) |
| `porOrigem` | tokens por origem: chat, documento e sala |
| `porHora` | horários de pico (mensagens por hora, horário de Brasília) |
| `topUsuarios` | os 5 usuários que mais gastam tokens |

### Dashboard (`frontend/dashboard.html`)
- Chart.js via `https://cdn.jsdelivr.net/npm/chart.js`, com o gráfico principal em `<canvas id="graficoTokens">`.
- Cartões com os totais, gráfico de tokens por dia, tokens por origem, horários de pico, top usuários e lista de gastos ao vivo.
- Usuário comum que tentar abrir recebe a mensagem de **403**. O botão **📊 Dashboard** no chat só aparece para admins.

### 🚀 Desafio Hacker: Dashboard em tempo real
Sempre que a IA responde (chat, documento ou sala), o servidor emite `novoGastoDeToken` com a quantidade de tokens. O Dashboard conecta no Socket.io com `{ token, painel: true }`, e o gráfico e os totais **sobem sozinhos**, sem F5.
- O evento vai só para a sala `admins` do Socket.io: usuário comum nunca recebe dados de custo.
- O socket do Dashboard só é aceito se o Token for de admin (`APENAS_ADMIN`), e não conta como "usuário online" da sala.

## ⚡ Sala Pública em Tempo Real (Sprint 7)

```
Aba A ──emit('novaMensagem')──▶ Servidor (Socket.io)
                                   │ 1. valida o Token JWT na conexão (io.use)
                                   │ 2. censura palavrões
                                   │ 3. salva no MongoDB (coleção mensagemsalas)
                                   ├──io.emit('mensagemRecebida')──▶ Aba A, Aba B, Aba C...
                                   │
                                   └─ contém @gemini ou @bot?
                                        sim → Gemini responde → io.emit('mensagemRecebida') como "🤖 Moderador Gemini"
                                        não → a IA fica em silêncio
```

**Segurança:** o Front conecta com `io(URL, { auth: { token } })`. No back-end, o middleware `io.use` verifica o JWT e **recusa a conexão** (`NAO_AUTORIZADO`) se o token faltar ou for inválido. O nome do autor vem do Token, nunca do Front.

**Proteções extras:** mensagens de até 1000 caracteres, anti-flood (1 mensagem a cada 0,5 s) e cada usuário só chama o bot a cada 5 s.

**🚀 Desafio Hacker (os dois):**
- **"Fulano está digitando..."** em itálico abaixo do chat, que some quando a pessoa envia (o robô também aparece enquanto pensa).
- **Contador de usuários online:** 🟢 N usuários online na sala, no topo, que sobe e desce quando abas abrem e fecham.

**Eventos do Socket.io:**

| Evento | Direção | Dados |
|---|---|---|
| `novaMensagem` | Front → Servidor | `{ texto }` |
| `mensagemRecebida` | Servidor → todos | `{ autor, usuarioId, texto, tipo: 'usuario' \| 'bot', dataHora }` |
| `historicoSala` | Servidor → quem entrou | últimas 50 mensagens |
| `identidade` | Servidor → quem entrou | `{ usuarioId, nome }` |
| `usuariosOnline` | Servidor → todos | número de conexões |
| `digitando` / `parouDeDigitar` | Front → Servidor | — |
| `usuarioDigitando` / `usuarioParouDeDigitar` | Servidor → os outros | `{ usuarioId, nome }` |
| `botDigitando` | Servidor → todos | `true` / `false` |
| `avisoSala` | Servidor → quem enviou | mensagem de aviso |

**No Front-end:** depois do login, a tela inicial é a **💬 Sala Pública**. O botão **🎲 Mestre do Jogo** volta para o jogo, o RAG e as imagens.

## 📄 RAG: Conversar com Documento (Sprint 6)

```
Front (FormData: documento + pergunta + Bearer Token)
      ↓
autenticarToken (sem Token → 401)
      ↓
multer.memoryStorage() → arquivo só na RAM (nada salvo no disco do Render)
      ↓
pdf-parse (PDF) ou buffer.toString (TXT) → texto puro
      ↓
MongoDB: salva o TEXTO do documento ativo do usuário (RAG Persistente)
      ↓
Prompt RAG: regra "responda APENAS com o documento" + DOCUMENTO + PERGUNTA
      ↓
Gemini (sem ferramentas, temperatura 0.1) → resposta em Markdown → marked.js no Front
```

**Prompt anti-alucinação:** se a resposta não estiver no texto, a IA responde exatamente
_"Desculpe, não encontrei essa informação no documento."_

**🚀 Desafio Hacker (RAG Persistente):** o texto extraído fica salvo no MongoDB (coleção `documentos`, um documento ativo por usuário). O usuário envia o arquivo **uma vez** e continua fazendo perguntas sem reenviar. Depois do F5 o documento continua ativo. Enviar outro arquivo substitui o anterior.

**Regras de upload:** apenas `.pdf` ou `.txt` · até **10 MB** · PDF escaneado (só imagem, sem texto) → `422` com mensagem amigável · outros formatos → `400`.

**No Front-end:** botão **📄 Conversar com Documento** liga o modo documento, mostra a barra com o arquivo ativo e o campo `<input type="file" id="docUpload" accept=".pdf, .txt">`.

## 🩺 Health Check e Monitoramento

A rota pública `GET /api/health` faz um *ping* no MongoDB:

```json
{ "status": "ok", "bancoDeDados": "conectado", "timestamp": "2026-11-28T20:00:00.000Z" }
```

Se o banco não responder, devolve `503`. No Front, uma luz mostra 🟢 **Sistema Operacional** ou 🔴 **API Offline**. Um monitor do **UptimeRobot** consulta a rota a cada 5 minutos.

## 🔌 Rotas

| Método | Rota | Acesso | Descrição |
|---|---|---|---|
| GET | `/api/health` | Pública | Health Check: `{ status, bancoDeDados, timestamp }` |
| POST | `/api/auth/register` | Pública | `{ nome, email, senha }` → cria a conta |
| POST | `/api/auth/login` | Pública | `{ email, senha }` → `{ token, nome }` |
| GET | `/api/auth/perfil` | 🔒 Token | Nome, e-mail e XP do usuário |
| POST | `/api/chat/documento` | 🔒 Token | `multipart/form-data`: `documento` (PDF/TXT, opcional se já houver um salvo) + `pergunta` → `{ resposta, documento }` |
| GET | `/api/chat/documento` | 🔒 Token | Documento ativo do usuário (ou `null`) |
| DELETE | `/api/chat/documento` | 🔒 Token | Remove o documento ativo |
| POST | `/api/chat` | 🔒 Token | `{ pergunta }` → `{ resposta, xpGanho }` |
| POST | `/api/chat/vision` | 🔒 Token | `multipart/form-data`: `imagem` + `prompt` → `{ resposta, imagemUrl }` |
| GET | `/api/chat/historico` | 🔒 Token | Últimas 50 mensagens |
| DELETE | `/api/chat/limpar` | 🔒 Token | Apaga o histórico (o XP continua) |
| GET | `/api/ranking` | 🔒 Token | Top 10 por XP |
| GET | `/api/analytics/tokens` | 🔒 Token + 👑 Admin | Estatísticas de tokens e uso (Aggregation Pipeline) |
| POST | `/api/pdf` | 🔒 Token | `{ historico }` → PDF com o resumo |

## 📁 Estrutura

```
├── controllers/
│   ├── authController.js
│   ├── analyticsController.js # Aggregation Pipeline do Dashboard
│   ├── chatController.js
│   ├── documentController.js  # RAG: extração (pdf-parse) + prompt + Gemini
│   ├── pdfController.js
│   └── rankingController.js
├── middlewares/
│   ├── apenasAdmin.js         # RBAC: só admin passa (senão 403)
│   ├── authMiddleware.js      # autenticarToken (JWT)
│   └── uploadMiddleware.js    # multer para imagens
├── models/
│   ├── Documento.js           # texto do documento ativo por usuário
│   ├── MensagemSala.js        # mensagens da Sala Pública
│   ├── Mensagem.js
│   └── Usuario.js
├── routes/
│   ├── analyticsRoutes.js     # /api/analytics/tokens (autenticarToken + apenasAdmin)
│   ├── documentRoutes.js      # /api/chat/documento + multer memoryStorage
│   ├── authRoutes.js
│   ├── chatRoutes.js
│   ├── healthRoutes.js
│   ├── pdfRoutes.js
│   └── rankingRoutes.js
├── services/
│   ├── moderadorService.js    # Moderador Gemini: gatilho @gemini, censura e resposta
│   ├── telemetriaService.js   # lê os tokens do Gemini e avisa o Dashboard em tempo real
│   └── ...                    # clima, moedas, Cloudinary, XP
├── sockets/
│   └── salaSocket.js          # Socket.io: auth JWT, broadcast, bot, digitando, online
├── tests/
│   ├── analytics.test.js      # testes automatizados da Sprint 8 (RBAC, tokens, analytics)
│   ├── documento.test.js      # testes automatizados do RAG
│   └── sala.test.js           # testes automatizados da Sala (WebSocket)
├── tools/ferramentas.js
├── frontend/
│   ├── config.js               # URL da API no Render (única linha que muda por Sprint)
│   ├── dashboard.html          # Centro de Comando (Chart.js + tempo real)
│   ├── index.html
│   └── style.css
├── .env.example
├── .gitignore
├── package.json
├── README.md
└── server.js
```

## ▶️ Como rodar

1. `npm install`
2. Copie `.env.example` para `.env` e preencha:
   - `GEMINI_API_KEY` → https://aistudio.google.com/apikey
   - `GEMINI_MODEL` (opcional) → padrão `gemini-2.5-flash`
   - `MONGO_URI` → MongoDB Atlas (Connect → Drivers)
   - `WEATHER_API_KEY` → https://home.openweathermap.org/api_keys
   - `JWT_SECRET` → um texto longo e difícil
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` → painel do Cloudinary
3. `npm start` → site em `http://localhost:3000` e Dashboard em `http://localhost:3000/dashboard.html`
4. `npm test` → roda os testes automatizados (não precisa de `.env`)
5. **Deploy:** depois de criar o serviço no Render, troque a URL em `frontend/config.js` (é o único lugar). Aberto pelo próprio Render ou no `localhost`, o site descobre a API sozinho.

Requer **Node.js 22.3 ou superior** (exigência do `pdf-parse` v2).

## 🧪 Testes

**Automatizados (`npm test`):**

| Teste | Requisito |
|---|---|
| `role` String com padrão `"user"` no Usuario | REQ-001 (Sprint 8) |
| `apenasAdmin`: admin passa, usuário comum recebe 403 | REQ-002 |
| `tokensGastos` Number com padrão 0 na Mensagem | REQ-003 |
| Leitura de `usageMetadata.totalTokenCount` | REQ-004 |
| Analytics usa `Mensagem.aggregate` + `$group` + `$sum`, sem `.find()` | REQ-005 |
| `/api/analytics/tokens`: sem Token → 401, usuário comum → 403 | REQ-006 |
| `dashboard.html` tem o Chart.js via CDN e o `canvas#graficoTokens` | REQ-007 |
| Dashboard só conecta no socket se for admin e recebe `novoGastoDeToken` | Desafio Hacker |
| Extrai o texto de um PDF gerado na memória | REQ-004 (Sprint 6) |
| Extrai o texto de um TXT | — |
| Recusa formatos que não são PDF nem TXT | — |
| Prompt RAG contém documento, pergunta e regra anti-alucinação | REQ-003 (Sprint 6) |
| `POST /api/chat/documento` sem Token → `401` | REQ-001 (Sprint 6) |
| Socket sem Token ou com Token inválido é recusado | Segurança de Socket |
| Mensagem da Aba A chega na Aba B com o nome do autor | Fim do F5 + Identificação |
| Conversa normal não chama a IA; `@gemini` chama e o bot responde para todos | Invocation Trigger |
| Palavrão é censurado antes do broadcast | Moderação |
| Contador online sobe e desce; aviso de "digitando" chega aos outros | Desafio Hacker |

**Manuais (aceite):**

| Teste | Esperado |
|---|---|
| Abrir o site em duas abas (ou uma anônima com outra conta) e mandar mensagem na Aba A | Aparece na Aba B na hora, com o nome de quem enviou |
| Conversar sem `@gemini` | A IA fica em silêncio |
| Mandar `@gemini, me ajude` | O 🤖 Moderador Gemini responde para todos |
| Digitar na Aba A | A Aba B mostra "Fulano está digitando..." |
| Fechar uma aba | O contador de online diminui |

**Manuais da Sprint 6 (RAG):**

| Teste | Esperado |
|---|---|
| Chamar `/api/chat/documento` no Insomnia sem Token | `401 Unauthorized` |
| PDF das regras do IFPR + "Qual é a capital da França?" | "Desculpe, não encontrei essa informação no documento." |
| Pergunta sobre um dado que existe no PDF | Resposta correta com base no texto |
| Resposta com negrito ou listas | Renderizada pelo marked.js |
| Nova pergunta sem reenviar o arquivo (e após F5) | A IA continua respondendo sobre o mesmo documento |

## 🛠️ Tecnologias

Node.js · Express · Socket.io (WebSocket) · Chart.js · MongoDB Aggregation Pipeline · RBAC · Multer (memoryStorage) · pdf-parse · RAG · Google Gemini · Mongoose · MongoDB Atlas · bcryptjs · JSON Web Token · Cloudinary · marked.js · DOMPurify · PDFKit · OpenWeatherMap · AwesomeAPI · UptimeRobot

# Crónicas da Party

Aplicação simples para uma mesa de RPG publicar histórias e votar nelas. Cada jogador tem no máximo **2 votos por dia**, calculados em UTC. O ranking mostra primeiro as histórias com mais votos.

## O que já está implementado

- Login e registo usando apenas ID + palavra-passe na interface.
- O ID é convertido internamente para `id@party.example.com`.
- Criação e remoção de histórias.
- Ranking por total de votos; desempate pela história mais recente.
- Máximo de dois votos diários por utilizador.
- Bloqueio de voto na própria história.
- Um voto ativo por utilizador em cada história.
- Remoção de voto.
- Regra diária validada atomicamente no PostgreSQL.
- Row Level Security no Supabase.
- Layout responsivo.

## Pré-requisitos

- Node.js 20 ou superior.
- Uma conta gratuita no Supabase.
- GitHub e Vercel para publicação gratuita.

## 1. Criar o Supabase

1. Crie um projeto em Supabase.
2. Abra **SQL Editor**.
3. Cole e execute todo o conteúdo de `supabase/schema.sql`.
4. Abra **Authentication → Providers → Email**.
5. Mantenha email/password ativo.
6. **Desative “Confirm email”**, pois a app usa emails internos fictícios.
7. Em **Project Settings → API**, copie:
   - Project URL;
   - chave pública `anon` ou `publishable`.

## 2. Configurar localmente

```bash
cp .env.example .env.local
```

Edite `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL=https://SEU-PROJETO.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=SUA_CHAVE_PUBLICA
```

Instale e execute:

```bash
npm install
npm run dev
```

Abra `http://localhost:3000`.

## 3. Teste recomendado

Crie três contas:

1. Conta A publica duas histórias.
2. Conta B vota em duas histórias.
3. Conta B tenta um terceiro voto: deve falhar.
4. Conta A tenta votar na própria história: deve falhar.
5. Conta B remove um voto criado hoje: deve recuperar uma vaga.
6. Atualize a página e confirme que o ranking permanece.

## 4. Publicar no GitHub

```bash
git init
git add .
git commit -m "Crónicas da Party"
git branch -M main
git remote add origin URL_DO_REPOSITORIO
git push -u origin main
```

## 5. Publicar na Vercel

1. Na Vercel, selecione **Add New → Project**.
2. Importe o repositório do GitHub.
3. Adicione as variáveis `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
4. Faça o deploy.

## Regras adotadas

- O dia reinicia à meia-noite UTC.
- O voto fica no ranking até ser removido.
- Remover um voto criado hoje devolve uma das duas vagas de hoje.
- Remover um voto antigo não altera a quota do dia atual.
- Depois de remover, o jogador pode votar novamente na mesma história, sujeito ao limite diário.

## Nota de segurança

A app é intencionalmente simples, mas não guarda palavras-passe manualmente. O Supabase Auth trata das palavras-passe e sessões. A chave pública pode ficar no browser; a chave `service_role` nunca deve ser adicionada ao projeto frontend.

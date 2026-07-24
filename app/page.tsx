"use client";

import type { Session } from "@supabase/supabase-js";
import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import { isSupabaseConfigured, supabase } from "@/lib/supabase";

type StoryRow = {
  id: number;
  author_id: string;
  username: string;
  title: string;
  content: string;
  created_at: string;
  votes_count: number | string;
  has_voted: boolean;
};

type VoteStatus = {
  used_today: number;
  remaining_today: number;
};

const MAX_DAILY_VOTES = 2;

function normalizeId(value: string) {
  return value.trim().toLowerCase();
}

function idToEmail(value: string) {
  return `${normalizeId(value)}@party.example.com`;
}

function readableError(error: unknown) {
  if (typeof error === "object" && error && "message" in error) {
    return String((error as { message: unknown }).message);
  }
  return "Ocorreu um erro inesperado.";
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function rankMark(index: number) {
  if (index === 0) return "🥇";
  if (index === 1) return "🥈";
  if (index === 2) return "🥉";
  return `#${index + 1}`;
}

export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(!isSupabaseConfigured);
  const [authMode, setAuthMode] = useState<"login" | "signup">("login");
  const [playerId, setPlayerId] = useState("");
  const [password, setPassword] = useState("");
  const [stories, setStories] = useState<StoryRow[]>([]);
  const [voteStatus, setVoteStatus] = useState<VoteStatus>({ used_today: 0, remaining_today: 2 });
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [showComposer, setShowComposer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loadingFeed, setLoadingFeed] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const username = useMemo(() => {
    const metadataName = session?.user.user_metadata?.username;
    if (typeof metadataName === "string" && metadataName) return metadataName;
    return session?.user.email?.split("@")[0] ?? "aventureiro";
  }, [session]);

  const loadDashboard = useCallback(async () => {
    if (!session?.user) return;
    setLoadingFeed(true);
    setError("");

    const [feedResult, statusResult] = await Promise.all([
      supabase.rpc("get_story_feed"),
      supabase.rpc("get_vote_status"),
    ]);

    if (feedResult.error) {
      setError(readableError(feedResult.error));
    } else {
      setStories((feedResult.data ?? []) as StoryRow[]);
    }

    if (statusResult.error) {
      setError((current) => current || readableError(statusResult.error));
    } else {
      const row = Array.isArray(statusResult.data) ? statusResult.data[0] : statusResult.data;
      if (row) {
        setVoteStatus({
          used_today: Number(row.used_today),
          remaining_today: Number(row.remaining_today),
        });
      }
    }

    setLoadingFeed(false);
  }, [session?.user]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setSessionReady(true);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      setSessionReady(true);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!session?.user) return;

    const timeoutId = window.setTimeout(() => {
      void loadDashboard();
    }, 0);

    return () => window.clearTimeout(timeoutId);
  }, [session?.user, loadDashboard]);

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");

    const normalized = normalizeId(playerId);
    if (!/^[a-z0-9_-]{3,24}$/.test(normalized)) {
      setError("O ID deve ter 3 a 24 caracteres: letras minúsculas, números, _ ou -.");
      return;
    }
    if (password.length < 6) {
      setError("A palavra-passe precisa de pelo menos 6 caracteres.");
      return;
    }

    setBusy(true);
    const email = idToEmail(normalized);

    if (authMode === "signup") {
      const { data, error: authError } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { username: normalized } },
      });

      if (authError) {
        setError(readableError(authError));
      } else if (!data.session) {
        setMessage("Conta criada. Desative a confirmação de email no Supabase para entrar sem email real.");
      } else {
        setMessage("Conta criada. Bem-vindo à party!");
      }
    } else {
      const { error: authError } = await supabase.auth.signInWithPassword({ email, password });
      if (authError) setError("ID ou palavra-passe inválidos.");
    }

    setBusy(false);
  }

  async function handleLogout() {
    setBusy(true);
    await supabase.auth.signOut();
    setStories([]);
    setBusy(false);
  }

  async function handleCreateStory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!session?.user) return;
    setError("");
    setMessage("");

    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    if (!cleanTitle || !cleanContent) {
      setError("Preencha o título e a história.");
      return;
    }

    setBusy(true);
    const { error: insertError } = await supabase.from("stories").insert({
      author_id: session.user.id,
      title: cleanTitle,
      content: cleanContent,
    });

    if (insertError) {
      setError(readableError(insertError));
    } else {
      setTitle("");
      setContent("");
      setShowComposer(false);
      setMessage("História publicada.");
      await loadDashboard();
    }
    setBusy(false);
  }

  async function handleVote(story: StoryRow) {
    setBusy(true);
    setError("");
    setMessage("");

    const result = story.has_voted
      ? await supabase.rpc("remove_vote", { p_story_id: story.id })
      : await supabase.rpc("cast_vote", { p_story_id: story.id });

    if (result.error) {
      setError(readableError(result.error));
    } else {
      setMessage(story.has_voted ? "Voto removido." : "Voto registado.");
      await loadDashboard();
    }
    setBusy(false);
  }

  async function handleDelete(storyId: number) {
    if (!window.confirm("Apagar esta história definitivamente?")) return;
    setBusy(true);
    const { error: deleteError } = await supabase.from("stories").delete().eq("id", storyId);
    if (deleteError) setError(readableError(deleteError));
    else {
      setMessage("História apagada.");
      await loadDashboard();
    }
    setBusy(false);
  }

  if (!isSupabaseConfigured) {
    return (
      <main className="center-shell">
        <section className="setup-card">
          <span className="crest">⚔️</span>
          <h1>Crónicas da Party</h1>
          <p>A aplicação está pronta, mas ainda faltam as credenciais do Supabase.</p>
          <ol>
            <li>Copie <code>.env.example</code> para <code>.env.local</code>.</li>
            <li>Preencha a URL e a chave pública do seu projeto.</li>
            <li>Execute novamente <code>npm run dev</code>.</li>
          </ol>
        </section>
      </main>
    );
  }

  if (!sessionReady) {
    return <main className="center-shell"><p className="loading-rune">A abrir o grimório…</p></main>;
  }

  if (!session) {
    return (
      <main className="center-shell">
        <section className="auth-card">
          <span className="crest">🛡️</span>
          <p className="eyebrow">Mural da campanha</p>
          <h1>Crónicas da Party</h1>
          <p className="subtitle">Escreva feitos, rumores e desastres memoráveis. A mesa decide o que vira lenda.</p>

          <div className="mode-switch" aria-label="Escolher modo de autenticação">
            <button className={authMode === "login" ? "active" : ""} onClick={() => setAuthMode("login")} type="button">Entrar</button>
            <button className={authMode === "signup" ? "active" : ""} onClick={() => setAuthMode("signup")} type="button">Criar conta</button>
          </div>

          <form onSubmit={handleAuth} className="stack-form">
            <label>
              ID do jogador
              <input autoComplete="username" value={playerId} onChange={(event) => setPlayerId(event.target.value)} placeholder="ex.: aragorn" maxLength={24} />
            </label>
            <label>
              Palavra-passe
              <input autoComplete={authMode === "login" ? "current-password" : "new-password"} type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="mínimo 6 caracteres" />
            </label>
            {error && <p className="notice error">{error}</p>}
            {message && <p className="notice success">{message}</p>}
            <button className="primary-button" disabled={busy} type="submit">
              {busy ? "A consultar os oráculos…" : authMode === "login" ? "Entrar na taverna" : "Juntar-se à party"}
            </button>
          </form>
        </section>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">Mural da campanha</p>
          <h1>Crónicas da Party</h1>
        </div>
        <div className="player-box">
          <span>🧙 {username}</span>
          <button className="ghost-button" onClick={handleLogout} disabled={busy}>Sair</button>
        </div>
      </header>

      <section className="control-panel">
        <div>
          <strong>{voteStatus.used_today} de {MAX_DAILY_VOTES} votos usados hoje</strong>
          <p>O dia reinicia às 00:00 UTC.</p>
        </div>
        <div className="control-actions">
          <button className="ghost-button" onClick={() => void loadDashboard()} disabled={loadingFeed || busy}>Atualizar</button>
          <button className="primary-button compact" onClick={() => setShowComposer((value) => !value)}>
            {showComposer ? "Fechar" : "+ Nova história"}
          </button>
        </div>
      </section>

      {showComposer && (
        <section className="composer-card">
          <h2>Registrar uma nova crónica</h2>
          <form onSubmit={handleCreateStory} className="stack-form">
            <label>
              Título
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} placeholder="A noite em que o bardo explodiu a ponte" />
              <small>{title.length}/100</small>
            </label>
            <label>
              História
              <textarea value={content} onChange={(event) => setContent(event.target.value)} maxLength={1500} rows={7} placeholder="Conte o feito em poucas linhas…" />
              <small>{content.length}/1500</small>
            </label>
            <button className="primary-button" disabled={busy}>Publicar no mural</button>
          </form>
        </section>
      )}

      {error && <p className="notice error wide">{error}</p>}
      {message && <p className="notice success wide">{message}</p>}

      <section className="feed-heading">
        <div>
          <p className="eyebrow">Ranking da mesa</p>
          <h2>Histórias mais votadas</h2>
        </div>
        <span>{stories.length} {stories.length === 1 ? "história" : "histórias"}</span>
      </section>

      {loadingFeed ? (
        <p className="empty-state">A ordenar os pergaminhos…</p>
      ) : stories.length === 0 ? (
        <p className="empty-state">Nenhuma história ainda. Alguém precisa cometer uma imprudência memorável.</p>
      ) : (
        <div className="story-list">
          {stories.map((story, index) => {
            const isAuthor = story.author_id === session.user.id;
            const cannotSpendAnother = voteStatus.remaining_today <= 0 && !story.has_voted;
            return (
              <article className="story-card" key={story.id}>
                <div className="rank-column">
                  <span className="rank-mark">{rankMark(index)}</span>
                  <strong>{Number(story.votes_count)}</strong>
                  <span>votos</span>
                </div>
                <div className="story-main">
                  <div className="story-meta">
                    <span>por <strong>{story.username}</strong></span>
                    <time dateTime={story.created_at}>{formatDate(story.created_at)}</time>
                  </div>
                  <h3>{story.title}</h3>
                  <p className="story-content">{story.content}</p>
                  <div className="story-actions">
                    <button
                      className={story.has_voted ? "vote-button voted" : "vote-button"}
                      onClick={() => void handleVote(story)}
                      disabled={busy || isAuthor || cannotSpendAnother}
                      title={isAuthor ? "Não é permitido votar na própria história" : cannotSpendAnother ? "Os dois votos de hoje já foram usados" : undefined}
                    >
                      {isAuthor ? "Sua história" : story.has_voted ? "▲ Remover voto" : "▲ Dar upvote"}
                    </button>
                    {isAuthor && <button className="danger-link" onClick={() => void handleDelete(story.id)} disabled={busy}>Apagar</button>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <footer>
        Dois votos por jogador por dia. O banco de dados é o mestre das regras.
      </footer>
    </main>
  );
}

"use client";

import { useState, useTransition } from "react";
import { CollapsibleCard } from "@/components/dashboard/collapsible-card";
import { RefreshButton } from "@/components/dashboard/refresh-button";
import { addIncidentComment } from "@/lib/api";
import { countLabel } from "@/lib/labels";
import type { Incident, UserRole } from "@/lib/types";

// Mesmo limite da API.
const MAX_MESSAGE_LENGTH = 10_000;

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

/** Para a triagem do agente abrir a conversa e pôr o rascunho na resposta. */
export const CONVERSATION_CARD_ID = "incident-conversation";
export const REPLY_FIELD_ID = "incident-reply";

/**
 * Conversa entre a empresa e a equipe. O admin escreve quando quiser; o
 * cliente responde depois que a equipe mandou a primeira mensagem (a API
 * confere a mesma regra). O texto da resposta fica com a página, que pode
 * preenchê-lo com o rascunho do agente.
 */
export function IncidentConversation({
  incident,
  role,
  readOnly = false,
  message,
  onMessageChange,
  onUpdated,
  onRefresh,
}: {
  incident: Incident;
  role: UserRole;
  /** Chamado excluído: a conversa fica só para leitura. */
  readOnly?: boolean;
  message: string;
  onMessageChange: (message: string) => void;
  onUpdated: (incident: Incident) => void;
  onRefresh: () => Promise<void>;
}) {
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const comments = incident.comments;
  const canWrite =
    role === "ADMIN" ||
    comments.some((comment) => comment.authorRole === "ADMIN");

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    startTransition(async () => {
      try {
        onUpdated(await addIncidentComment(incident.id, message));
        onMessageChange("");
      } catch (caught) {
        setError(
          caught instanceof Error
            ? caught.message
            : "Não foi possível enviar a mensagem.",
        );
      }
    });
  }

  return (
    <CollapsibleCard
      id={CONVERSATION_CARD_ID}
      title="Conversa"
      description={
        role === "ADMIN"
          ? "Mensagens trocadas com a empresa sobre este chamado."
          : "Mensagens trocadas com a equipe de suporte sobre este chamado."
      }
      summary={countLabel(comments.length, "mensagem", "mensagens")}
      action={<RefreshButton label="Atualizar conversa" onRefresh={onRefresh} />}
    >
      {comments.length ? (
        <ol className="space-y-3">
          {comments.map((comment) => (
            <li
              key={comment.id}
              className={`rounded-2xl border p-4 ${
                comment.authorRole === "ADMIN"
                  ? "border-primary/30 bg-primary/5"
                  : "app-surface-muted"
              }`}
            >
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="font-medium">{comment.authorName}</span>
                {comment.authorRole === "ADMIN" ? (
                  <span className="badge badge-primary badge-sm">Suporte</span>
                ) : null}
                <span className="text-base-content/55">
                  {formatDate(comment.createdAt)}
                </span>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">
                {comment.message}
              </p>
            </li>
          ))}
        </ol>
      ) : (
        <div className="app-surface-muted rounded-2xl border border-dashed p-5 text-sm text-base-content/60">
          {role === "ADMIN"
            ? "Nenhuma mensagem ainda. Depois da primeira resposta da equipe, a empresa também pode escrever aqui."
            : "Nenhuma mensagem ainda."}
        </div>
      )}

      {readOnly ? null : canWrite ? (
        <form className="space-y-3" onSubmit={handleSubmit}>
          <label className="form-control">
            <span className="label-text mb-2">
              {role === "ADMIN" ? "Responder à empresa" : "Responder à equipe"}
            </span>
            <textarea
              id={REPLY_FIELD_ID}
              rows={4}
              required
              maxLength={MAX_MESSAGE_LENGTH}
              value={message}
              onChange={(event) => onMessageChange(event.target.value)}
              className="textarea textarea-bordered w-full"
              placeholder={
                role === "ADMIN"
                  ? "Escreva para a empresa: andamento, pedido de informação, orientação."
                  : "Acrescente informações, responda à equipe ou avise se o problema mudou."
              }
            />
          </label>

          {error ? <div className="alert alert-error text-sm">{error}</div> : null}

          <div className="flex justify-end">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isPending || !message.trim()}
            >
              {isPending ? "Enviando..." : "Enviar mensagem"}
            </button>
          </div>
        </form>
      ) : (
        <p className="text-sm text-base-content/60">
          Você poderá responder aqui assim que a equipe de suporte enviar a
          primeira mensagem. Enquanto isso, acompanhe o status e anexe
          evidências no chamado.
        </p>
      )}
    </CollapsibleCard>
  );
}

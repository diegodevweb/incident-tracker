"use client";

import { CollapsibleCard } from "@/components/dashboard/collapsible-card";
import { getIncidentPriorityLabel } from "@/lib/labels";
import type { AgentTriage, Incident } from "@/lib/types";
import { IncidentPriorityBadge } from "./incident-priority-badge";

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function Section({
  title,
  text,
  tone = "plain",
}: {
  title: string;
  text: string | null;
  tone?: "plain" | "attention";
}) {
  if (!text?.trim()) {
    return null;
  }

  return (
    <div
      className={
        tone === "attention"
          ? "rounded-2xl border border-warning/40 bg-warning/10 p-4"
          : ""
      }
    >
      <h4 className="text-sm font-semibold">{title}</h4>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">
        {text}
      </p>
    </div>
  );
}

/**
 * A triagem que o agente de triagem (Claude Code) fez do chamado: o que ele
 * entendeu, o que já fez, o que propõe e o que precisa saber da equipe. Só o
 * admin vê. O rascunho de resposta não sai sozinho: "Usar como resposta" só
 * o coloca na caixa da conversa, para o admin revisar e enviar.
 */
export function IncidentAgentTriage({
  incident,
  readOnly = false,
  onUseDraft,
}: {
  incident: Incident;
  /** Chamado excluído: o rascunho não vai para a conversa. */
  readOnly?: boolean;
  onUseDraft: (draft: string) => void;
}) {
  const [latest, ...earlier] = incident.agentTriages;

  if (!latest) {
    return null;
  }

  // Depois de uma reabertura, a triagem mais recente pode ser a da abertura.
  const fromEarlierCycle =
    incident.sla !== null &&
    new Date(latest.cycleStartedAt).getTime() !==
      new Date(incident.sla.startedAt).getTime();

  return (
    <CollapsibleCard
      title="Triagem do agente"
      description="Leitura do chamado feita pelo Claude Code. A empresa não vê esta triagem, e nada é enviado sem você."
      summary={latest.category}
      defaultOpen
    >
      <TriageBody
        incident={incident}
        triage={latest}
        note={
          fromEarlierCycle
            ? "Esta triagem é de antes da última reabertura."
            : null
        }
        readOnly={readOnly}
        onUseDraft={onUseDraft}
      />

      {earlier.length ? (
        <details className="app-surface-muted rounded-2xl border p-4">
          <summary className="cursor-pointer text-sm font-medium">
            {earlier.length === 1
              ? "1 triagem anterior"
              : `${earlier.length} triagens anteriores`}
          </summary>
          <ol className="mt-4 space-y-4">
            {earlier.map((triage) => (
              <li key={triage.id} className="space-y-1 text-sm">
                <div className="text-base-content/60">
                  {formatDate(triage.createdAt)} · {triage.category}
                </div>
                <p className="whitespace-pre-wrap break-words leading-6">
                  {triage.summary}
                </p>
              </li>
            ))}
          </ol>
        </details>
      ) : null}
    </CollapsibleCard>
  );
}

function TriageBody({
  incident,
  triage,
  note,
  readOnly,
  onUseDraft,
}: {
  incident: Incident;
  triage: AgentTriage;
  note: string | null;
  readOnly: boolean;
  onUseDraft: (draft: string) => void;
}) {
  const draft = triage.draftReply;

  return (
    <div className="space-y-4">
      {/* A categoria já está no cabeçalho do card. */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {triage.suggestedPriority ? (
          <span
            className="flex items-center gap-1"
            title={`Hoje: ${getIncidentPriorityLabel(incident.priority, incident.source)}`}
          >
            <span className="text-base-content/70">Sugere criticidade</span>
            <IncidentPriorityBadge
              priority={triage.suggestedPriority}
              source={incident.source}
            />
          </span>
        ) : null}
        {triage.suggestedN1 ? (
          <span className="badge badge-warning badge-outline">Sugere N1</span>
        ) : null}
        <span className="text-base-content/55">
          {formatDate(triage.createdAt)}
        </span>
      </div>

      {note ? <div className="alert text-sm">{note}</div> : null}

      <Section title="Resumo" text={triage.summary} />
      <Section title="O que já fez" text={triage.actionsTaken} />
      <Section title="Próximos passos" text={triage.nextSteps} />
      <Section
        title="Dúvidas para a equipe"
        text={triage.questions}
        tone="attention"
      />

      {draft?.trim() ? (
        <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
          <h4 className="text-sm font-semibold">
            Rascunho de resposta à empresa
          </h4>
          <p className="whitespace-pre-wrap break-words text-sm leading-6">
            {draft}
          </p>
          {readOnly ? null : (
            <div className="flex justify-end">
              <button
                type="button"
                className="btn btn-sm btn-primary btn-outline"
                onClick={() => onUseDraft(draft)}
              >
                Usar como resposta
              </button>
            </div>
          )}
        </div>
      ) : null}

      {triage.sessionUrl ? (
        <a
          href={triage.sessionUrl}
          target="_blank"
          rel="noreferrer"
          className="link link-hover text-sm text-base-content/70"
        >
          Ver o raciocínio do agente na sessão do Claude Code
        </a>
      ) : null}
    </div>
  );
}

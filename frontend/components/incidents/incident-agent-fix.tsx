"use client";

import { useState, useTransition } from "react";
import { CollapsibleCard } from "@/components/dashboard/collapsible-card";
import { reviewIncidentFix } from "@/lib/api";
import type {
  AgentFix,
  AgentFixDecision,
  AgentFixStatus,
  Incident,
} from "@/lib/types";

// Mesmo limite da API para a nota de quem revisa.
const MAX_NOTE_LENGTH = 10_000;

const STATUS_LABEL: Record<AgentFixStatus, string> = {
  PROPOSED: "Esperando revisão",
  APPROVED: "Aprovada",
  CHANGES_REQUESTED: "Ajuste pedido",
  DISCARDED: "Descartada",
  SUPERSEDED: "Substituída",
  PR_OPENED: "PR aberto",
  FAILED: "PR não aberto",
};

const STATUS_BADGE: Record<AgentFixStatus, string> = {
  PROPOSED: "badge-warning",
  APPROVED: "badge-info",
  CHANGES_REQUESTED: "badge-warning badge-outline",
  DISCARDED: "badge-ghost",
  SUPERSEDED: "badge-ghost",
  PR_OPENED: "badge-success",
  FAILED: "badge-error",
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function errorMessage(caught: unknown, fallback: string) {
  return caught instanceof Error ? caught.message : fallback;
}

function StatusBadge({ status }: { status: AgentFixStatus }) {
  return (
    <span className={`badge badge-sm ${STATUS_BADGE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

/** Arquivos e linhas que o diff muda, para o resumo acima dele. */
function diffStats(patch: string) {
  const lines = patch.split("\n");

  return {
    files: lines.filter((line) => line.startsWith("diff --git ")).length,
    added: lines.filter(
      (line) => line.startsWith("+") && !line.startsWith("+++ "),
    ).length,
    removed: lines.filter(
      (line) => line.startsWith("-") && !line.startsWith("--- "),
    ).length,
  };
}

function lineClass(line: string) {
  if (line.startsWith("diff --git ")) {
    return "mt-3 border-t border-base-300 pt-3 font-semibold first:mt-0 first:border-t-0 first:pt-0";
  }

  if (
    line.startsWith("+++ ") ||
    line.startsWith("--- ") ||
    line.startsWith("index ") ||
    line.startsWith("new file") ||
    line.startsWith("deleted file") ||
    line.startsWith("similarity ") ||
    line.startsWith("rename ")
  ) {
    return "text-base-content/55";
  }

  if (line.startsWith("@@")) {
    return "text-info";
  }

  if (line.startsWith("+")) {
    return "bg-success/15";
  }

  if (line.startsWith("-")) {
    return "bg-error/15";
  }

  return "";
}

/** O diff como o git mostra, com as linhas somadas e tiradas coloridas. */
function DiffView({ patch }: { patch: string }) {
  const stats = diffStats(patch);
  const lines = patch.replace(/\n$/, "").split("\n");

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <h4 className="font-semibold">Diff</h4>
        <span className="text-base-content/60">
          {stats.files === 1 ? "1 arquivo" : `${stats.files} arquivos`}
        </span>
        <span className="text-success">+{stats.added}</span>
        <span className="text-error">−{stats.removed}</span>
      </div>
      <div className="app-surface-muted max-h-[32rem] overflow-auto rounded-2xl border p-3">
        {/* w-max: o fundo das linhas acompanha a rolagem horizontal. */}
        <pre className="w-max min-w-full font-mono text-xs leading-5">
          {lines.map((line, index) => (
            <div
              key={index}
              className={`whitespace-pre px-2 ${lineClass(line)}`}
            >
              {line || " "}
            </div>
          ))}
        </pre>
      </div>
    </div>
  );
}

function Section({ title, text }: { title: string; text: string | null }) {
  if (!text?.trim()) {
    return null;
  }

  return (
    <div>
      <h4 className="text-sm font-semibold">{title}</h4>
      <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">
        {text}
      </p>
    </div>
  );
}

/** Onde a correção está e o que acontece a seguir, em uma frase. */
function StatusNotice({ fix }: { fix: AgentFix }) {
  const by = fix.reviewedByName ? ` por ${fix.reviewedByName}` : "";

  switch (fix.status) {
    case "PROPOSED":
      return (
        <div className="alert alert-warning text-sm">
          Esperando a sua revisão. O agente não fez commit: nada vai para o
          repositório antes de você aprovar.
        </div>
      );
    case "APPROVED":
      return (
        <div className="alert alert-info text-sm">
          Aprovada{by}. O agente vai aplicar exatamente este diff, fazer o
          commit numa branch e abrir o pull request.
        </div>
      );
    case "CHANGES_REQUESTED":
      return (
        <div className="alert text-sm">
          <div>
            <p>
              Ajuste pedido{by}. O agente vai mandar uma versão nova para você
              revisar.
            </p>
            {fix.reviewNote ? (
              <p className="mt-2 whitespace-pre-wrap break-words">
                <span className="font-medium">Pedido:</span> {fix.reviewNote}
              </p>
            ) : null}
          </div>
        </div>
      );
    case "PR_OPENED":
      return (
        <div className="alert alert-success text-sm">
          <div>
            <p>
              O agente abriu o pull request. O merge e o deploy ficam com você.
            </p>
            {fix.pullRequestUrl ? (
              <a
                href={fix.pullRequestUrl}
                target="_blank"
                rel="noreferrer"
                className="link mt-1 inline-block font-medium"
              >
                Ver o pull request
              </a>
            ) : null}
          </div>
        </div>
      );
    case "FAILED":
      return (
        <div className="alert alert-error text-sm">
          <div>
            <p className="font-medium">
              O agente não conseguiu abrir o pull request.
            </p>
            {fix.failureReason ? (
              <p className="mt-1 whitespace-pre-wrap break-words">
                {fix.failureReason}
              </p>
            ) : null}
            <p className="mt-1">
              Tente de novo, peça um ajuste (por exemplo, refazer sobre o código
              atual) ou descarte.
            </p>
          </div>
        </div>
      );
    case "DISCARDED":
      return <div className="alert text-sm">Descartada{by}.</div>;
    case "SUPERSEDED":
      return (
        <div className="alert text-sm">
          Uma versão mais nova tomou o lugar desta.
        </div>
      );
  }
}

/** Aprovar, pedir ajuste ou descartar, conforme o estado da correção. */
function ReviewActions({
  incident,
  fix,
  onUpdated,
}: {
  incident: Incident;
  fix: AgentFix;
  onUpdated: (incident: Incident) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const canApprove = fix.status === "PROPOSED" || fix.status === "FAILED";
  const canDiscard = canApprove || fix.status === "CHANGES_REQUESTED";

  if (!canDiscard) {
    return null;
  }

  function review(decision: AgentFixDecision, reviewNote?: string) {
    setError(null);

    startTransition(async () => {
      try {
        onUpdated(
          await reviewIncidentFix(incident.id, fix.id, decision, reviewNote),
        );
        setAsking(false);
        setNote("");
      } catch (caught) {
        setError(errorMessage(caught, "Não foi possível revisar a correção."));
      }
    });
  }

  function handleApprove() {
    if (
      window.confirm(
        `Aprovar a correção? O agente vai aplicar exatamente este diff em ${fix.repository}, fazer o commit numa branch e abrir o pull request. O merge e o deploy continuam com você.`,
      )
    ) {
      review("APPROVE");
    }
  }

  function handleDiscard() {
    if (
      window.confirm(
        "Descartar a correção? O agente não vai abrir PR nem mandar versão nova dela.",
      )
    ) {
      review("DISCARD");
    }
  }

  function handleRequestChanges(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    review("REQUEST_CHANGES", note.trim());
  }

  return (
    <div className="space-y-3">
      {error ? <div className="alert alert-error text-sm">{error}</div> : null}

      {asking ? (
        <form
          className="space-y-3 rounded-2xl border border-warning/40 bg-warning/5 p-4"
          onSubmit={handleRequestChanges}
        >
          <label className="form-control">
            <span className="label-text mb-2">
              O que o agente deve mudar na correção?
            </span>
            <textarea
              rows={4}
              required
              autoFocus
              maxLength={MAX_NOTE_LENGTH}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              className="textarea textarea-bordered w-full"
              placeholder="Ex.: cubra também o CFOP 6102 e adicione um teste para ele."
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={isPending}
              onClick={() => setAsking(false)}
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-sm btn-warning"
              disabled={isPending || !note.trim()}
            >
              {isPending ? "Enviando..." : "Enviar pedido de ajuste"}
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={isPending}
            onClick={handleDiscard}
          >
            Descartar
          </button>
          {canApprove ? (
            <>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                disabled={isPending}
                onClick={() => setAsking(true)}
              >
                Pedir ajuste
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={isPending}
                onClick={handleApprove}
              >
                {isPending
                  ? "Enviando..."
                  : fix.status === "FAILED"
                    ? "Tentar de novo"
                    : "Aprovar e abrir PR"}
              </button>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}

/**
 * A correção de código que o agente preparou para o chamado: o diff, o que
 * ele validou e onde ela está. Só o admin vê. Nada vai para o repositório
 * sem aprovação: aprovada, o agente aplica o diff e abre o PR; o merge e o
 * deploy continuam com a equipe.
 */
export function IncidentAgentFix({
  incident,
  readOnly = false,
  onUpdated,
}: {
  incident: Incident;
  /** Chamado excluído: dá para ler, não para revisar. */
  readOnly?: boolean;
  onUpdated: (incident: Incident) => void;
}) {
  const [latest, ...earlier] = incident.agentFixes;
  // Abre sozinho quando há algo a decidir, e só na chegada: depois de aprovar
  // ou pedir ajuste o card continua como o admin deixou.
  const [initiallyOpen] = useState(
    latest?.status === "PROPOSED" || latest?.status === "FAILED",
  );

  if (!latest) {
    return null;
  }

  return (
    <CollapsibleCard
      title="Correção proposta pelo agente"
      description="Mudança de código preparada pelo Claude Code, sem commit. Só vira pull request se você aprovar; o merge e o deploy continuam com você."
      summary={STATUS_LABEL[latest.status]}
      defaultOpen={initiallyOpen}
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <StatusBadge status={latest.status} />
          <span className="font-mono">{latest.repository}</span>
          {latest.baseCommit ? (
            <span
              className="font-mono text-base-content/55"
              title="Commit sobre o qual o diff foi feito"
            >
              @ {latest.baseCommit.slice(0, 7)}
            </span>
          ) : null}
          <span className="text-base-content/55">
            {formatDate(latest.createdAt)}
          </span>
        </div>

        <StatusNotice fix={latest} />

        <Section title="O que muda" text={latest.summary} />
        <Section title="Como o agente validou" text={latest.testsRun} />
        {latest.status !== "CHANGES_REQUESTED" ? (
          <Section
            title="Observação de quem revisou"
            text={latest.reviewNote}
          />
        ) : null}

        <DiffView patch={latest.patch} />

        {readOnly ? null : (
          <ReviewActions
            incident={incident}
            fix={latest}
            onUpdated={onUpdated}
          />
        )}

        {earlier.length ? (
          <details className="app-surface-muted rounded-2xl border p-4">
            <summary className="cursor-pointer text-sm font-medium">
              {earlier.length === 1
                ? "1 versão anterior"
                : `${earlier.length} versões anteriores`}
            </summary>
            <ol className="mt-4 space-y-4">
              {earlier.map((fix) => (
                <li key={fix.id} className="space-y-1 text-sm">
                  <div className="flex flex-wrap items-center gap-2 text-base-content/60">
                    <span>{formatDate(fix.createdAt)}</span>
                    <StatusBadge status={fix.status} />
                  </div>
                  <p className="whitespace-pre-wrap break-words leading-6">
                    {fix.summary}
                  </p>
                  {fix.reviewNote ? (
                    <p className="whitespace-pre-wrap break-words leading-6 text-base-content/70">
                      <span className="font-medium">
                        {fix.reviewedByName ?? "Equipe"}:
                      </span>{" "}
                      {fix.reviewNote}
                    </p>
                  ) : null}
                  {fix.pullRequestUrl ? (
                    <a
                      href={fix.pullRequestUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="link link-hover"
                    >
                      Ver o pull request
                    </a>
                  ) : null}
                </li>
              ))}
            </ol>
          </details>
        ) : null}
      </div>
    </CollapsibleCard>
  );
}

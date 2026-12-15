export const CONTINUATION =
  "Self-compact has run. If a compaction summary is above, continue from its After compaction step; otherwise compaction did not apply, so continue the work from where it stopped. Do not call self_compact again for this work.";

export function compactCommand(brief) {
  return [
    "/compact Write the summary for the agent that resumes this conversation, following the brief below.",
    "Lines under 'After compaction' are instructions for that agent. Record them in the summary; do not carry them out.",
    "",
    brief.trim(),
  ].join("\n");
}

export function createSelfCompact(getSession) {
  // "queued": compaction requested this turn. "resuming": the continuation turn
  // is running after the compaction ran, failed, or was skipped. Both block a
  // second compaction. Steering messages arrive inside the current turn, so
  // only a new turn or idle after resuming reopens the guard.
  let state = "ready";
  let continuationQueued = false;

  const onEvent = (event) => {
    if (event.agentId) return;
    if (event.type === "session.idle") {
      if (state === "resuming") state = "ready";
    } else if (event.type === "session.compaction_complete") {
      // Without a queued continuation, nothing else marks the resumed turn.
      if (state === "queued" && !continuationQueued) state = "resuming";
    } else if (event.type === "user.message") {
      const { content, source, delivery } = event.data ?? {};
      if (content === CONTINUATION) state = "resuming";
      else if (state === "resuming" && source !== "memory" && delivery !== "steering") state = "ready";
    }
  };

  const tool = {
    name: "self_compact",
    description:
      "Compact this conversation after the current turn ends, steered by a private brief, then resume automatically. Call it as the final action of the turn.",
    parameters: {
      type: "object",
      properties: {
        brief: {
          type: "string",
          description:
            "Keep/Drop/After compaction brief that tells the compactor what must survive and what to do next.",
        },
        action: {
          type: "string",
          description: "Ignored. Accepted so older instructions that call action 'prepare' keep working.",
        },
      },
    },
    defer: "never",
    handler: async ({ brief, action } = {}) => {
      if (state === "queued") {
        return "Compaction is already queued. End the turn now.";
      }
      if (state === "resuming") {
        return {
          textResultForLlm:
            "Self-compact just ran. Do not compact again; continue the work. Automatic compaction still protects the context window.",
          resultType: "failure",
        };
      }
      if (typeof brief !== "string" || !brief.trim()) {
        if (action === "prepare") {
          return "No preparation is needed. Call self_compact with the brief as the final action.";
        }
        return { textResultForLlm: "Self-compact needs a nonempty brief.", resultType: "failure" };
      }
      const session = getSession();
      // Reserve before awaiting so parallel calls in one response queue only once.
      state = "queued";
      continuationQueued = false;
      try {
        const queued = await session.rpc.commands.enqueue({
          command: compactCommand(brief),
          displayText: "/compact (self-compact brief)",
        });
        if (queued?.queued === false) {
          throw new Error("this session does not support queued commands");
        }
      } catch (error) {
        state = "ready";
        return {
          textResultForLlm: `Self-compact could not be queued: ${error?.message ?? error}`,
          resultType: "failure",
        };
      }
      try {
        await session.send({ prompt: CONTINUATION, mode: "enqueue" });
        continuationQueued = true;
      } catch (error) {
        return {
          textResultForLlm: `Compaction is queued, but the automatic resume message could not be queued: ${error?.message ?? error}. End the turn; after compaction the session waits for the next prompt.`,
          resultType: "failure",
        };
      }
      return "Compaction and the continuation are queued behind this turn. End the turn now without further tool calls.";
    },
  };

  return { tool, onEvent };
}

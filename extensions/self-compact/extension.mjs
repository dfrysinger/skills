import { joinSession } from "@github/copilot-sdk/extension";

import { createSelfCompact } from "./tool.mjs";

let session;
const selfCompact = createSelfCompact(() => session);
session = await joinSession({ tools: [selfCompact.tool] });
session.on(selfCompact.onEvent);

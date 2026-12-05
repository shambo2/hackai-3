import { INTRO_MAX_WORDS, type DraftIntroInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

export const draftIntroPrompt: PromptDef<DraftIntroInput> = {
  version: "draftIntro@1",
  system: system(
    "You write the short message a creator sends to a mutual friend, asking them to forward a question to an insider.",
    "Return {subject, body}.",
    [
      "The body is addressed to the mutual by first name and names the mutual.",
      "It says who the requester is in a few words, names the insider, and the goal, and asks for a quick forward.",
      `Body under ${INTRO_MAX_WORDS - 10} words. Plain words, warm, no hype, no emojis, no flattery, no made-up facts.`,
      "Make it easy to say no. Sign with the requester's first name.",
      "subject: under 8 words.",
    ],
    [
      'Requester {"name":"Rae Okafor","niche":"tea"}, mutual {"name":"Jun Park"}, insider {"name":"Tomas Reyes"}, goal "paid TikTok video with Brightfield Teas"',
      'Output: {"subject":"Quick forward to Tomas?","body":"Hi Jun, could you forward this to Tomas? I\'m Rae, a tea creator, and I\'m talking to Brightfield Teas about a paid TikTok video. Tomas has worked with them, and two minutes on rates and who to contact would help a lot. No pressure at all, thanks either way. Rae"}',
    ],
  ),
  user: (input) =>
    [
      "Draft the forward request.",
      dataBlock("requester", input.requester),
      dataBlock("mutual", input.mutual),
      dataBlock("insider", input.insider),
      dataBlock("goal", input.goal),
    ].join("\n\n"),
};

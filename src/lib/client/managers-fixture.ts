/**
 * A FindManagersResponse shaped like the seeded GET /api/managers/find (invented names only).
 * Used by fixture mode (NEXT_PUBLIC_USE_FIXTURE=1) and by the find page tests.
 */
import type { FindManagersResponse } from "@/lib/api/contracts";

const bright = ["ans_mgr_bright_1", "ans_mgr_bright_2", "ans_mgr_bright_3"];
const star = ["ans_mgr_star_1", "ans_mgr_star_3"];

export const FIND_MANAGERS_FIXTURE: FindManagersResponse = {
  requester: { id: "cr_you", name: "Riley Moreau", niche: "beauty", followers: 6200 },
  similarCount: 11,
  managers: [
    {
      rank: 1,
      managerId: "br_mgr_brightline",
      name: "Brightline Creator Management",
      score: 0.6656,
      clientCount: 3,
      answerCount: 3,
      commissionPct: 17,
      commissionAnswerIds: bright,
      signAgain: { yes: 3, total: 3, share: 1, answered: 3, answerIds: bright },
      dealsCameIn: { yes: 3, total: 3, share: 1, answered: 3, answerIds: bright },
      redFlags: [],
      readiness: {
        text: "Clients like you signed at 3.9K-7.4K followers.",
        minFollowers: 3900,
        maxFollowers: 7400,
        label: "3.9K-7.4K",
        citations: [
          { id: "ev_mgr_bright_3", kind: "contract", label: "Contract with Brightline Creator Management" },
          { id: "ev_mgr_bright_1", kind: "contract", label: "Contract with Brightline Creator Management" },
          { id: "ev_mgr_bright_2", kind: "contract", label: "Contract with Brightline Creator Management" },
        ],
      },
      happyClient: { id: "cr_m01", name: "Leah Ferreira", followers: 9100, answerIds: ["ans_mgr_bright_1"] },
      referral: {
        hops: [
          { id: "cr_you", name: "Riley Moreau", role: "you", tie: "met", tieWeight: 0.7 },
          { id: "cr_m10", name: "Tamsin Reid", role: "mutual", tie: "met", tieWeight: 0.8 },
          { id: "cr_m01", name: "Leah Ferreira", role: "client", tie: null, tieWeight: null },
        ],
        hopCount: 2,
        strength: 0.56,
        firstHopId: "cr_m10",
        intro: null,
      },
    },
    {
      rank: 2,
      managerId: "br_mgr_harbor",
      name: "Harbor & Vine Management",
      score: 0.1188,
      clientCount: 1,
      answerCount: 1,
      commissionPct: 22,
      commissionAnswerIds: ["ans_mgr_harbor_1"],
      signAgain: { yes: 0, total: 1, share: 0, answered: 1, answerIds: ["ans_mgr_harbor_1"] },
      dealsCameIn: { yes: 0, total: 0, share: null, answered: 0, answerIds: [] },
      redFlags: [],
      readiness: {
        text: "One client like you signed at 8.2K followers.",
        minFollowers: 8200,
        maxFollowers: 8200,
        label: "8.2K",
        citations: [{ id: "ev_mgr_harbor_1", kind: "contract", label: "Contract with Harbor & Vine Management" }],
      },
      happyClient: null,
      referral: null,
    },
    {
      rank: 3,
      managerId: "br_mgr_starpath",
      name: "Starpath Talent Group",
      score: 0,
      clientCount: 2,
      answerCount: 2,
      commissionPct: 30,
      commissionAnswerIds: star,
      signAgain: { yes: 0, total: 2, share: 0, answered: 2, answerIds: star },
      dealsCameIn: { yes: 0, total: 1, share: 0, answered: 2, answerIds: star },
      redFlags: [
        {
          kind: "upfront_fee",
          label: "Charged an upfront fee",
          count: 2,
          texts: ["Charged a $299 upfront fee", "Upfront fee before any deal"],
          answerIds: star,
        },
        { kind: "long_exclusive", label: "Long exclusive contract", count: 2, texts: ["24 months exclusive"], answerIds: star },
        {
          kind: "cut_of_own_deals",
          label: "Took a cut of deals the creator found",
          count: 1,
          texts: ["Took a 30% cut of self-found deals"],
          answerIds: ["ans_mgr_star_1"],
        },
      ],
      readiness: {
        text: "Clients like you signed at 2.9K-7.6K followers.",
        minFollowers: 2900,
        maxFollowers: 7600,
        label: "2.9K-7.6K",
        citations: [
          { id: "ev_mgr_star_1", kind: "contract", label: "Contract with Starpath Talent Group" },
          { id: "ev_mgr_star_3", kind: "contract", label: "Contract with Starpath Talent Group" },
        ],
      },
      happyClient: null,
      referral: null,
    },
  ],
  pickManagerId: "br_mgr_brightline",
};

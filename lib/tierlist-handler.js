import { createClient } from "@supabase/supabase-js";

const TIER_WEIGHTS = { S: 5, A: 4, B: 3, C: 2, D: 1 };
const TIER_LETTERS = ["S", "A", "B", "C", "D"];

/**
 * GET /api/tierlist
 * Returns { clone_id: "S" | "A" | ... }
 */
export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") return res.status(204).end();

  if (req.method === "GET") {
    try {
      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_KEY
      );
      const { data, error } = await supabase
        .from("tierlist_votes")
        .select("*");

      if (error) throw error;

      const communityMap = {};

      (data || []).forEach((row) => {
        const { clone_id, s_count = 0, a_count = 0, b_count = 0, c_count = 0, d_count = 0 } = row;
        const totalVotes = s_count + a_count + b_count + c_count + d_count;
        if (totalVotes === 0) return;

        const avgScore =
          (s_count * 5 + a_count * 4 + b_count * 3 + c_count * 2 + d_count * 1) /
          totalVotes;

        const tierIndex = Math.min(4, Math.max(0, Math.round(5 - avgScore)));
        communityMap[clone_id] = TIER_LETTERS[tierIndex];
      });

      return res.status(200).json(communityMap);
    } catch (err) {
      console.error("GET /api/tierlist error:", err);
      return res.status(500).json({ error: "Failed to fetch community tier list" });
    }
  }

  if (req.method === "POST") {
    try {
      const supabase = createClient(
        process.env.SUPABASE_URL,
        process.env.SUPABASE_SERVICE_KEY
      );
      const { votes } = req.body;
      if (!Array.isArray(votes) || votes.length === 0) {
        return res.status(400).json({ error: "Missing or empty votes array" });
      }

      for (const { cloneId, tier } of votes) {
        if (!cloneId || !TIER_WEIGHTS[tier]) continue;

        const column = `${tier.toLowerCase()}_count`;

        const { data: existing, error: fetchError } = await supabase
          .from("tierlist_votes")
          .select("*")
          .eq("clone_id", cloneId)
          .maybeSingle();

        if (fetchError) throw fetchError;

        if (existing) {
          const { error: updateError } = await supabase
            .from("tierlist_votes")
            .update({ [column]: (existing[column] || 0) + 1 })
            .eq("clone_id", cloneId);

          if (updateError) throw updateError;
        } else {
          const newRow = {
            clone_id: cloneId,
            s_count: 0,
            a_count: 0,
            b_count: 0,
            c_count: 0,
            d_count: 0,
            [column]: 1,
          };
          const { error: insertError } = await supabase
            .from("tierlist_votes")
            .insert(newRow);
          if (insertError) throw insertError;
        }
      }

      return res.status(200).json({ ok: true });
    } catch (err) {
      console.error("POST /api/tierlist error:", err);
      return res.status(500).json({ error: "Failed to submit votes" });
    }
  }

  res.setHeader("Allow", "GET, POST, OPTIONS");
  return res.status(405).json({ error: "Method not allowed" });
}
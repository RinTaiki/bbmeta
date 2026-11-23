import { createClient, PostgrestBuilder } from "@supabase/supabase-js";

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SERVICE_KEY,
);

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");

  if (req.method === "OPTIONS") return res.status(200).end();
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });

  let { tag } = req.query;
  if (!tag) return res.status(400).json({ error: "Missing tag" });

  try {
    const { data: activeSeason } = await supabase
    .from("seasons")
    .select("started_at")
    .eq("is_current", true)
    .maybeSingle();

    let sinceDate = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

    if (activeSeason && activeSeason.started_at) {
      sinceDate = activeSeason.started_at;
    }

    const { data, error } = await supabase
    .from("player_snapshots")
    .select("captured_at, rank, trophies")
    .eq("player_tag", tag)
    .gte("captured_at", sinceDate)
    .order("captured_at", { ascending: true })
    .limit(1000);

    if (error) return res.status(500).json({ error: error.message });

    const points = data || [];

    let bestRank = null, peakTrophies = null, lowestTrophies = null;
    for (const p of points) {
      if (p.rank != null && (bestRank === null || p.rank < bestRank)) bestRank = p.rank;
      if (p.trophies != null) {
        if (peakTrophies === null || p.trophies > peakTrophies) peakTrophies = p.trophies;
        if (lowestTrophies === null || p.trophies < lowestTrophies) lowestTrophies = p.trophies;
      }
    }

    res.setHeader("Cache-Control", "public, s-maxage=300");
    return res.status(200).json({
      tag,
      points,
      summary: {
        count: points.length,
        bestRank,
        peakTrophies,
        lowestTrophies,
        firstSeen: points[0]?.captured_at || null,
        lastSeen: points[points.length - 1]?.captured_at || null,
      },
    });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
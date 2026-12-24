import { env } from "cloudflare:workers";

export async function resetDatabase(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM session_answers"),
    env.DB.prepare("DELETE FROM sessions"),
    env.DB.prepare("DELETE FROM review_items"),
    env.DB.prepare("DELETE FROM concept_lessons"),
    env.DB.prepare("DELETE FROM concept_sources"),
    env.DB.prepare("DELETE FROM concept_prerequisites"),
    env.DB.prepare("DELETE FROM concepts"),
    env.DB.prepare("DELETE FROM sources"),
    env.DB.prepare("DELETE FROM roadmap_proposals"),
    env.DB.prepare("DELETE FROM roadmaps"),
    env.DB.prepare("DELETE FROM goals"),
    env.DB.prepare("DELETE FROM chat_messages"),
    env.DB.prepare("DELETE FROM usage_records"),
    env.DB.prepare("DELETE FROM ai_providers"),
    env.DB.prepare("DELETE FROM settings"),
    env.DB.prepare(
      "INSERT INTO settings (key, value) VALUES ('timezone', 'Asia/Jakarta'), ('budget_cap_usd', '5')"
    ),
  ]);
}

#!/usr/bin/env bash
# گزارش مصرف دروازهٔ هوش مصنوعی به تومان، به تفکیک کلید (هر پنل/سرویس یک کلید) و مدل.
# نرخ از TOMAN_PER_1K_TOKENS در .env می‌آید (پیش‌فرض ۷۰۰ تومان برای هر هزار توکن).
# چون درخواست‌ها در دیتابیس litellm ثبت می‌شوند، این گزارش به پنل وب هم وابسته نیست.
set -euo pipefail
cd "$(dirname "$0")/.."
set -a
. ./.env
set +a
RATE="${TOMAN_PER_1K_TOKENS:-700}"

docker compose exec -T postgres psql -U dana -d litellm -v ON_ERROR_STOP=1 -v rate="$RATE" <<'SQL'
SELECT COALESCE(NULLIF(v.key_alias, ''), s.api_key) AS panel,
       split_part(s.model, '/', 2)                    AS model,
       count(*)                                      AS requests,
       sum(s.prompt_tokens)                          AS tokens_in,
       sum(s.completion_tokens)                      AS tokens_out,
       sum(s.total_tokens)                          AS tokens_total,
       round(sum(s.total_tokens) * :rate / 1000.0)   AS toman
FROM "LiteLLM_SpendLogs" s
LEFT JOIN "LiteLLM_VerificationToken" v ON v.token = s.api_key
GROUP BY 1, 2
ORDER BY toman DESC;
SQL

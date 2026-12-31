-- Status pages are created and edited through `statuspage.propose` (a whole
-- draft validated against the live widget registry, confirmed on a card). The
-- generated create/update tools are gone. Rewrite their names in stored
-- memories, skills and conversations' activated tool lists to the propose tool,
-- in both spellings (`plugin_tool` and `plugin.tool`). Word boundaries (\y)
-- keep longer names from matching.
DO $$
DECLARE
  r record;
  pattern text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('statuspage', 'createStatusPage', 'propose'),
      ('statuspage', 'updateStatusPage', 'propose')
    ) AS m(plugin, old_name, new_name)
  LOOP
    pattern := '\y' || r.plugin || '([._])' || r.old_name || '\y';
    UPDATE "ai_memory"
      SET "content" = regexp_replace("content", pattern, r.plugin || '\1' || r.new_name, 'g')
      WHERE "content" ~ pattern;
    UPDATE "ai_skill"
      SET "system_prompt" = regexp_replace("system_prompt", pattern, r.plugin || '\1' || r.new_name, 'g')
      WHERE "system_prompt" ~ pattern;
    UPDATE "ai_skill"
      SET "prompt_template" = regexp_replace("prompt_template", pattern, r.plugin || '\1' || r.new_name, 'g')
      WHERE "prompt_template" ~ pattern;
    UPDATE "ai_conversations"
      SET "activated_tools" = regexp_replace("activated_tools"::text, pattern, r.plugin || '\1' || r.new_name, 'g')::jsonb
      WHERE "activated_tools"::text ~ pattern;
  END LOOP;
END $$;

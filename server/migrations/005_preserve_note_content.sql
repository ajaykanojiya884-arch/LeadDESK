UPDATE notes SET content = COALESCE(body, '') WHERE content IS NULL;

-- Knowledge answers and keyword lists were VARCHAR(191): any answer longer than 191 letters
-- failed to save (HTTP 500). Widening to TEXT keeps every existing row as it is.
ALTER TABLE `ChatKnowledgeEntry`
  MODIFY `keywords` TEXT NOT NULL,
  MODIFY `answer` TEXT NOT NULL;

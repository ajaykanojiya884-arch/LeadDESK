CREATE INDEX idx_leads_created_at_id ON leads (created_at DESC, id DESC);
CREATE INDEX idx_leads_team_created_at_id ON leads (team, created_at DESC, id DESC);
CREATE INDEX idx_notes_lead_id ON notes (lead_id);

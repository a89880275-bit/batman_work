-- Add one requested equipment category; preserve every existing code and history.
INSERT INTO equipment_types(code,name,icon_id,sort_order) VALUES('MFP_LARGE','복합기대형','printer',45) ON CONFLICT(code) DO NOTHING;

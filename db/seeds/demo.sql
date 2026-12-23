-- Reset only the workshop registrations in the explicitly selected local demo database.
SELECT id FROM events WHERE id = 1 FOR UPDATE;
DELETE FROM registrations WHERE event_id = 1;
INSERT INTO users (name, email)
SELECT 'Demo attendee ' || n, 'demo-attendee-' || n || '@campus.example'
FROM generate_series(1, 59) AS n
ON CONFLICT (email) DO NOTHING;
INSERT INTO registrations (event_id, student_id, status)
SELECT 1, id, 'confirmed' FROM users
WHERE email ~ '^demo-attendee-[0-9]+@campus\.example$'
ORDER BY id LIMIT 59;

INSERT INTO users (id, name, email) VALUES
  (1, 'Morgan Lee', 'morgan@campus.example'),
  (2, 'Alex Rivera', 'alex@campus.example'),
  (3, 'Sam Patel', 'sam@campus.example'),
  (4, 'Jordan Kim', 'jordan@campus.example'),
  (5, 'Taylor Chen', 'taylor@campus.example')
ON CONFLICT (id) DO NOTHING;

INSERT INTO events (id, title, starts_at, venue, capacity, organizer_id)
VALUES (1, 'Building your first web app', '2027-02-12 14:00:00+00',
        'Innovation Lab · Room 204', 60, 1)
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('users', 'id'), (SELECT max(id) FROM users));
SELECT setval(pg_get_serial_sequence('events', 'id'), (SELECT max(id) FROM events));

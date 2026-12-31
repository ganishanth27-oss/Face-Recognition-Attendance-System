-- =============================================================================
-- Smart Face Recognition Attendance Management System
-- Migration 002: Default School Structure, 4 Attendance Stages & System Settings
-- =============================================================================

-- Default 4 Attendance Stages
INSERT INTO public.attendance_stages (stage_number, name, start_time, end_time, is_active)
VALUES
    (1, 'Morning Attendance', '08:30:00', '09:30:00', TRUE),
    (2, 'Second Session Attendance', '11:00:00', '11:30:00', TRUE),
    (3, 'Third Session Attendance', '13:30:00', '14:00:00', TRUE),
    (4, 'Final Attendance', '15:15:00', '16:00:00', TRUE)
ON CONFLICT (stage_number) DO NOTHING;

-- Default System Settings
INSERT INTO public.system_settings (key, value, description)
VALUES
    ('school_name', '"Smart School Academy"'::jsonb, 'Display name of the institution'),
    ('recognition_threshold_high', '0.68'::jsonb, 'Cosine similarity >= this threshold is marked Recognized'),
    ('recognition_threshold_low', '0.50'::jsonb, 'Cosine similarity between low and high requires teacher verification'),
    ('min_face_samples', '4'::jsonb, 'Minimum recommended face samples per student registration'),
    ('min_blur_score', '45.0'::jsonb, 'Minimum Laplacian variance score for image sharpness check'),
    ('min_brightness', '45.0'::jsonb, 'Minimum mean grayscale brightness for lighting quality check'),
    ('max_brightness', '220.0'::jsonb, 'Maximum mean grayscale brightness for lighting quality check')
ON CONFLICT (key) DO NOTHING;

-- Default Classes (LKG, UKG, 1st to 12th)
INSERT INTO public.classes (name, display_order)
VALUES
    ('LKG', 1),
    ('UKG', 2),
    ('1st', 3),
    ('2nd', 4),
    ('3rd', 5),
    ('4th', 6),
    ('5th', 7),
    ('6th', 8),
    ('7th', 9),
    ('8th', 10),
    ('9th', 11),
    ('10th', 12),
    ('11th', 13),
    ('12th', 14)
ON CONFLICT (name) DO NOTHING;

-- Default Sections (A, B, C, D) for every class
INSERT INTO public.sections (class_id, name, capacity)
SELECT c.id, s.name, 40
FROM public.classes c
CROSS JOIN (VALUES ('A'), ('B'), ('C'), ('D')) AS s(name)
ON CONFLICT (class_id, name) DO NOTHING;

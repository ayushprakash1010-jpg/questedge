-- Seed script: adds the default skills to the "skills" table.
-- Safe to run again, and on a database in use: it only adds skills that are missing, and never
-- changes or deletes a row. Names are compared ignoring case.

INSERT INTO "skills" ("id", "name", "category", "industry", "is_global", "createdAt")
SELECT
  gen_random_uuid(),
  v."name"::text,
  v."category"::"SkillCategory",
  v."industry"::text,
  v."is_global"::boolean,
  now()
FROM (
  VALUES
    -- TECHNICAL — Software Engineering
    ('JavaScript', 'TECHNICAL', 'Software Engineering', true),
    ('TypeScript', 'TECHNICAL', 'Software Engineering', true),
    ('Python', 'TECHNICAL', 'Software Engineering', true),
    ('Java', 'TECHNICAL', 'Software Engineering', true),
    ('Go', 'TECHNICAL', 'Software Engineering', true),
    ('Rust', 'TECHNICAL', 'Software Engineering', true),
    ('C++', 'TECHNICAL', 'Software Engineering', true),
    ('React', 'TECHNICAL', 'Software Engineering', true),
    ('Next.js', 'TECHNICAL', 'Software Engineering', true),
    ('Angular', 'TECHNICAL', 'Software Engineering', true),
    ('Vue.js', 'TECHNICAL', 'Software Engineering', true),
    ('Node.js', 'TECHNICAL', 'Software Engineering', true),
    ('NestJS', 'TECHNICAL', 'Software Engineering', true),
    ('Django', 'TECHNICAL', 'Software Engineering', true),
    ('FastAPI', 'TECHNICAL', 'Software Engineering', true),
    ('Spring Boot', 'TECHNICAL', 'Software Engineering', true),
    ('PostgreSQL', 'TECHNICAL', 'Software Engineering', true),
    ('MongoDB', 'TECHNICAL', 'Software Engineering', true),
    ('Redis', 'TECHNICAL', 'Software Engineering', true),
    ('Docker', 'TECHNICAL', 'Software Engineering', true),
    ('Kubernetes', 'TECHNICAL', 'Software Engineering', true),
    ('AWS', 'TECHNICAL', 'Software Engineering', true),
    ('Azure', 'TECHNICAL', 'Software Engineering', true),
    ('GCP', 'TECHNICAL', 'Software Engineering', true),
    ('CI/CD', 'TECHNICAL', 'Software Engineering', true),
    ('GraphQL', 'TECHNICAL', 'Software Engineering', true),
    ('REST API Design', 'TECHNICAL', 'Software Engineering', true),
    ('Microservices Architecture', 'TECHNICAL', 'Software Engineering', true),
    ('System Design', 'TECHNICAL', 'Software Engineering', true),
    ('Data Structures & Algorithms', 'TECHNICAL', 'Software Engineering', true),
    ('Machine Learning', 'TECHNICAL', 'Software Engineering', true),
    ('DevOps', 'TECHNICAL', 'Software Engineering', true),
    ('Terraform', 'TECHNICAL', 'Software Engineering', true),
    ('Git', 'TECHNICAL', 'Software Engineering', true),
    ('Agile/Scrum', 'TECHNICAL', 'Software Engineering', true),

    -- TECHNICAL — Finance
    ('Financial Modeling', 'TECHNICAL', 'Finance', false),
    ('Risk Assessment', 'TECHNICAL', 'Finance', false),
    ('Regulatory Compliance', 'TECHNICAL', 'Finance', false),
    ('Bloomberg Terminal', 'TECHNICAL', 'Finance', false),
    ('Quantitative Analysis', 'TECHNICAL', 'Finance', false),
    ('Portfolio Management', 'TECHNICAL', 'Finance', false),
    ('Derivatives Pricing', 'TECHNICAL', 'Finance', false),
    ('AML/KYC', 'TECHNICAL', 'Finance', false),
    ('Tax Planning', 'TECHNICAL', 'Finance', false),
    ('Audit & Assurance', 'TECHNICAL', 'Finance', false),

    -- TECHNICAL — Healthcare
    ('Clinical Research', 'TECHNICAL', 'Healthcare', false),
    ('HIPAA Compliance', 'TECHNICAL', 'Healthcare', false),
    ('Electronic Health Records (EHR)', 'TECHNICAL', 'Healthcare', false),
    ('Medical Coding (ICD-10)', 'TECHNICAL', 'Healthcare', false),
    ('Pharmacovigilance', 'TECHNICAL', 'Healthcare', false),
    ('Clinical Trials Management', 'TECHNICAL', 'Healthcare', false),
    ('FDA Regulations', 'TECHNICAL', 'Healthcare', false),
    ('Patient Safety', 'TECHNICAL', 'Healthcare', false),

    -- TECHNICAL — Manufacturing
    ('Lean Manufacturing', 'TECHNICAL', 'Manufacturing', false),
    ('Six Sigma', 'TECHNICAL', 'Manufacturing', false),
    ('Supply Chain Management', 'TECHNICAL', 'Manufacturing', false),
    ('Quality Control', 'TECHNICAL', 'Manufacturing', false),
    ('CAD/CAM', 'TECHNICAL', 'Manufacturing', false),
    ('ISO 9001', 'TECHNICAL', 'Manufacturing', false),
    ('Production Planning', 'TECHNICAL', 'Manufacturing', false),
    ('ERP Systems (SAP)', 'TECHNICAL', 'Manufacturing', false),

    -- TECHNICAL — Retail
    ('Merchandising', 'TECHNICAL', 'Retail', false),
    ('Inventory Management', 'TECHNICAL', 'Retail', false),
    ('Point of Sale Systems', 'TECHNICAL', 'Retail', false),
    ('E-Commerce Platforms', 'TECHNICAL', 'Retail', false),
    ('Customer Analytics', 'TECHNICAL', 'Retail', false),
    ('Visual Merchandising', 'TECHNICAL', 'Retail', false),

    -- TECHNICAL — Marketing
    ('SEO/SEM', 'TECHNICAL', 'Marketing', false),
    ('Google Analytics', 'TECHNICAL', 'Marketing', false),
    ('Content Marketing', 'TECHNICAL', 'Marketing', false),
    ('Social Media Marketing', 'TECHNICAL', 'Marketing', false),
    ('Marketing Automation (HubSpot)', 'TECHNICAL', 'Marketing', false),
    ('A/B Testing', 'TECHNICAL', 'Marketing', false),
    ('Brand Strategy', 'TECHNICAL', 'Marketing', false),
    ('Copywriting', 'TECHNICAL', 'Marketing', false),

    -- LEADERSHIP (global)
    ('Strategic Thinking', 'LEADERSHIP', NULL, true),
    ('Team Building', 'LEADERSHIP', NULL, true),
    ('Decision Making', 'LEADERSHIP', NULL, true),
    ('Mentoring & Coaching', 'LEADERSHIP', NULL, true),
    ('Change Management', 'LEADERSHIP', NULL, true),
    ('Conflict Resolution', 'LEADERSHIP', NULL, true),
    ('Stakeholder Management', 'LEADERSHIP', NULL, true),
    ('Vision & Goal Setting', 'LEADERSHIP', NULL, true),
    ('Delegation', 'LEADERSHIP', NULL, true),
    ('Executive Presence', 'LEADERSHIP', NULL, true),
    ('Cross-Functional Collaboration', 'LEADERSHIP', NULL, true),
    ('Performance Management', 'LEADERSHIP', NULL, true),

    -- BEHAVIOURAL (global)
    ('Problem Solving', 'BEHAVIOURAL', NULL, true),
    ('Adaptability', 'BEHAVIOURAL', NULL, true),
    ('Ownership & Accountability', 'BEHAVIOURAL', NULL, true),
    ('Attention to Detail', 'BEHAVIOURAL', NULL, true),
    ('Time Management', 'BEHAVIOURAL', NULL, true),
    ('Critical Thinking', 'BEHAVIOURAL', NULL, true),
    ('Emotional Intelligence', 'BEHAVIOURAL', NULL, true),
    ('Resilience', 'BEHAVIOURAL', NULL, true),
    ('Growth Mindset', 'BEHAVIOURAL', NULL, true),
    ('Initiative', 'BEHAVIOURAL', NULL, true),
    ('Integrity & Ethics', 'BEHAVIOURAL', NULL, true),
    ('Work-Life Balance', 'BEHAVIOURAL', NULL, true),

    -- COMMUNICATION (global)
    ('Written Communication', 'COMMUNICATION', NULL, true),
    ('Verbal Communication', 'COMMUNICATION', NULL, true),
    ('Presentation Skills', 'COMMUNICATION', NULL, true),
    ('Active Listening', 'COMMUNICATION', NULL, true),
    ('Negotiation', 'COMMUNICATION', NULL, true),
    ('Persuasion & Influence', 'COMMUNICATION', NULL, true),
    ('Storytelling', 'COMMUNICATION', NULL, true),
    ('Technical Writing', 'COMMUNICATION', NULL, true),
    ('Public Speaking', 'COMMUNICATION', NULL, true),
    ('Cross-Cultural Communication', 'COMMUNICATION', NULL, true),

    -- DOMAIN (global)
    ('Project Management', 'DOMAIN', NULL, true),
    ('Product Management', 'DOMAIN', NULL, true),
    ('Business Analysis', 'DOMAIN', NULL, true),
    ('Data Analysis', 'DOMAIN', NULL, true),
    ('UX/UI Design', 'DOMAIN', NULL, true),
    ('Sales', 'DOMAIN', NULL, true),
    ('Customer Success', 'DOMAIN', NULL, true),
    ('Human Resources', 'DOMAIN', NULL, true),
    ('Operations Management', 'DOMAIN', NULL, true),
    ('Legal & Contracts', 'DOMAIN', NULL, true)
) AS v("name", "category", "industry", "is_global")
WHERE NOT EXISTS (
  SELECT 1 FROM "skills" s WHERE LOWER(s."name") = LOWER(v."name"::text)
)
ON CONFLICT DO NOTHING;

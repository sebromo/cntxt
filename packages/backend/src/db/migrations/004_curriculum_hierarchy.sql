CREATE TABLE cntxt.curriculum_uras (
  course_code text NOT NULL REFERENCES cntxt.curricula(course_code),
  ura_id text NOT NULL,
  description text NOT NULL DEFAULT '',
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (course_code, ura_id),
  UNIQUE (course_code, ordinal)
);

CREATE TABLE cntxt.curriculum_eras (
  course_code text NOT NULL,
  ura_id text NOT NULL,
  era_id text NOT NULL,
  description text NOT NULL DEFAULT '',
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  active boolean NOT NULL DEFAULT true,
  PRIMARY KEY (course_code, ura_id, era_id),
  UNIQUE (course_code, ura_id, ordinal),
  FOREIGN KEY (course_code, ura_id)
    REFERENCES cntxt.curriculum_uras(course_code, ura_id)
);

INSERT INTO cntxt.curriculum_uras (course_code, ura_id, description, ordinal)
SELECT course_code, 'URA', learning_outcome, 0
FROM cntxt.curricula;

INSERT INTO cntxt.curriculum_eras (course_code, ura_id, era_id, ordinal)
SELECT course_code, 'URA', 'ERA', 0
FROM cntxt.curricula;

ALTER TABLE cntxt.project_iras
  DROP CONSTRAINT project_iras_course_code_curriculum_ira_id_fkey;

ALTER TABLE cntxt.curriculum_iras
  ADD COLUMN ura_id text NOT NULL DEFAULT 'URA',
  ADD COLUMN era_id text NOT NULL DEFAULT 'ERA',
  ADD COLUMN ordinal integer NOT NULL DEFAULT 0 CHECK (ordinal >= 0);

WITH ranked AS (
  SELECT ctid, row_number() OVER (PARTITION BY course_code, ura_id, era_id ORDER BY ira_id) - 1 AS ordinal
  FROM cntxt.curriculum_iras
)
UPDATE cntxt.curriculum_iras ira
SET ordinal = ranked.ordinal
FROM ranked
WHERE ira.ctid = ranked.ctid;

ALTER TABLE cntxt.curriculum_iras
  DROP CONSTRAINT curriculum_iras_pkey,
  ADD CONSTRAINT curriculum_iras_pkey PRIMARY KEY (course_code, ura_id, era_id, ira_id),
  ADD CONSTRAINT curriculum_iras_era_ordinal_key UNIQUE (course_code, ura_id, era_id, ordinal),
  ADD CONSTRAINT curriculum_iras_era_fkey
    FOREIGN KEY (course_code, ura_id, era_id)
    REFERENCES cntxt.curriculum_eras(course_code, ura_id, era_id);

ALTER TABLE cntxt.project_iras
  ADD COLUMN ura_id text NOT NULL DEFAULT 'URA',
  ADD COLUMN era_id text NOT NULL DEFAULT 'ERA',
  ADD CONSTRAINT project_iras_curriculum_ira_fkey
    FOREIGN KEY (course_code, ura_id, era_id, curriculum_ira_id)
    REFERENCES cntxt.curriculum_iras(course_code, ura_id, era_id, ira_id);

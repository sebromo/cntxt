import type { Client } from "pg";

const RECONCILIATION_LOCK = "cntxt-academic-identity-reconciliation";

interface IdentityMatch {
  auth_user_id: string;
  provider_id: string;
  provider_subject: string;
  candidate_count: number;
  candidate_ids: string[];
}

const recordMatchIssue = async (
  client: Pick<Client, "query">,
  actorUserId: string,
  entity: "teacher" | "student",
  action: "academic_identity_match_ambiguous" | "academic_identity_match_conflict",
  authUserId: string,
  candidateIds: string[]
): Promise<void> => {
  const key = JSON.stringify({ authUserId, candidateIds });
  await client.query(
    `
    INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key)
    SELECT $1, $2, $3, $4::jsonb
    WHERE NOT EXISTS (
      SELECT 1 FROM cntxt.academic_admin_audit
      WHERE action = $2 AND entity_type = $3 AND entity_key = $4::jsonb
    )
  `,
    [actorUserId, action, entity, key]
  );
};

const teacherMatches = async (
  client: Pick<Client, "query">,
  authUserId: string | null,
  allowedDomains: readonly string[]
) =>
  client.query<IdentityMatch>(
    `
    WITH eligible_accounts AS (
      SELECT u.id AS auth_user_id, identity."providerId" AS provider_id,
        CASE WHEN identity."providerId" = 'google' THEN identity."accountId" ELSE u.id END AS provider_subject,
        lower(btrim(u.email)) AS email
      FROM cntxt."user" u
      JOIN LATERAL (
        SELECT a."providerId", a."accountId"
        FROM cntxt.account a
        WHERE a."userId" = u.id AND a."providerId" IN ('google', 'credential')
        ORDER BY CASE WHEN a."providerId" = 'google' THEN 0 ELSE 1 END
        LIMIT 1
      ) identity ON true
      WHERE u."emailVerified" = true
        AND split_part(lower(btrim(u.email)), '@', 2) = ANY($2::text[])
        AND ($1::text IS NULL OR u.id = $1)
    )
    SELECT a.auth_user_id, a.provider_id, a.provider_subject,
      count(DISTINCT t.teacher_id)::integer AS candidate_count,
      array_agg(DISTINCT t.teacher_id ORDER BY t.teacher_id) AS candidate_ids
    FROM eligible_accounts a
    JOIN cntxt.teachers t ON t.active
    JOIN cntxt.academic_groups g ON g.active
      AND coalesce((
        SELECT o.override_value FROM cntxt.academic_overrides o
        WHERE o.entity_type = 'group' AND o.period_id = g.period_id
          AND o.entity_id = g.group_id AND o.field_name = 'teacher_id'
      ), g.teacher_id) = t.teacher_id
    LEFT JOIN cntxt.academic_overrides email_override
      ON email_override.entity_type = 'teacher' AND email_override.entity_id = t.teacher_id
        AND email_override.field_name = 'institutional_email'
    WHERE lower(btrim(coalesce(email_override.override_value, t.teacher_email_institutional))) = a.email
    GROUP BY a.auth_user_id, a.provider_id, a.provider_subject
    ORDER BY a.auth_user_id
  `,
    [authUserId, allowedDomains]
  );

const studentMatches = async (
  client: Pick<Client, "query">,
  authUserId: string | null,
  allowedDomains: readonly string[]
) =>
  client.query<IdentityMatch>(
    `
    WITH eligible_accounts AS (
      SELECT u.id AS auth_user_id, identity."providerId" AS provider_id,
        CASE WHEN identity."providerId" = 'google' THEN identity."accountId" ELSE u.id END AS provider_subject,
        lower(btrim(u.email)) AS email
      FROM cntxt."user" u
      JOIN LATERAL (
        SELECT a."providerId", a."accountId"
        FROM cntxt.account a
        WHERE a."userId" = u.id AND a."providerId" IN ('google', 'credential')
        ORDER BY CASE WHEN a."providerId" = 'google' THEN 0 ELSE 1 END
        LIMIT 1
      ) identity ON true
      WHERE u."emailVerified" = true
        AND split_part(lower(btrim(u.email)), '@', 2) = ANY($2::text[])
        AND ($1::text IS NULL OR u.id = $1)
    )
    SELECT a.auth_user_id, a.provider_id, a.provider_subject,
      count(DISTINCT s.student_id)::integer AS candidate_count,
      array_agg(DISTINCT s.student_id ORDER BY s.student_id) AS candidate_ids
    FROM eligible_accounts a
    JOIN LATERAL (
      SELECT student.student_id
      FROM cntxt.students student
      LEFT JOIN cntxt.academic_overrides email_override
        ON email_override.entity_type = 'student' AND email_override.entity_id = student.student_id
          AND email_override.field_name = 'institutional_email'
      WHERE lower(btrim(coalesce(email_override.override_value, student.student_email_institutional))) = a.email
    ) s ON true
    JOIN cntxt.enrollments e ON e.student_id = s.student_id AND e.active
    JOIN cntxt.academic_groups g
      ON g.period_id = e.period_id AND g.group_id = e.group_id AND g.active
    GROUP BY a.auth_user_id, a.provider_id, a.provider_subject
    ORDER BY a.auth_user_id
  `,
    [authUserId, allowedDomains]
  );

const reconcileMatches = async (
  client: Pick<Client, "query">,
  matches: readonly IdentityMatch[],
  actorUserId: string,
  entity: "teacher" | "student"
): Promise<void> => {
  for (const match of matches) {
    if (match.candidate_count !== 1) {
      await recordMatchIssue(
        client,
        actorUserId,
        entity,
        "academic_identity_match_ambiguous",
        match.auth_user_id,
        match.candidate_ids
      );
      continue;
    }

    const identityId = match.candidate_ids[0];
    if (!identityId) continue;

    if (entity === "teacher") {
      const existing = await client.query<{ teacher_id: string; auth_user_id: string }>(
        `SELECT teacher_id, auth_user_id FROM cntxt.teacher_auth_links
         WHERE teacher_id = $1 OR auth_user_id = $2 FOR UPDATE`,
        [identityId, match.auth_user_id]
      );
      if (existing.rowCount) {
        if (existing.rows.some((link) => link.teacher_id !== identityId || link.auth_user_id !== match.auth_user_id)) {
          await recordMatchIssue(client, actorUserId, entity, "academic_identity_match_conflict", match.auth_user_id, [
            identityId
          ]);
        }
        continue;
      }

      const providerIssuer = match.provider_id === "google" ? "https://accounts.google.com" : "urn:cntxt:better-auth";
      const providerSubject = match.provider_id === "google" ? match.provider_subject : match.auth_user_id;
      const inserted = await client.query(
        `
        INSERT INTO cntxt.teacher_auth_links
          (teacher_id, auth_user_id, provider_issuer, provider_subject, linked_by, link_source)
        VALUES ($1, $2, $3, $4, $5, 'automatic')
        ON CONFLICT DO NOTHING
        RETURNING teacher_id
      `,
        [identityId, match.auth_user_id, providerIssuer, providerSubject, actorUserId]
      );
      if (!inserted.rowCount) {
        await recordMatchIssue(client, actorUserId, entity, "academic_identity_match_conflict", match.auth_user_id, [
          identityId
        ]);
        continue;
      }
    } else {
      const existing = await client.query<{ student_id: string; auth_user_id: string }>(
        `SELECT student_id, auth_user_id FROM cntxt.student_auth_links
         WHERE student_id = $1 OR auth_user_id = $2 FOR UPDATE`,
        [identityId, match.auth_user_id]
      );
      if (existing.rowCount) {
        if (existing.rows.some((link) => link.student_id !== identityId || link.auth_user_id !== match.auth_user_id)) {
          await recordMatchIssue(client, actorUserId, entity, "academic_identity_match_conflict", match.auth_user_id, [
            identityId
          ]);
        }
        continue;
      }

      const inserted = await client.query(
        `
        INSERT INTO cntxt.student_auth_links (auth_user_id, student_id, linked_by, link_source)
        VALUES ($1, $2, $3, 'automatic')
        ON CONFLICT DO NOTHING
        RETURNING student_id
      `,
        [match.auth_user_id, identityId, actorUserId]
      );
      if (!inserted.rowCount) {
        await recordMatchIssue(client, actorUserId, entity, "academic_identity_match_conflict", match.auth_user_id, [
          identityId
        ]);
        continue;
      }
    }

    await client.query(
      `
      INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, new_value)
      VALUES ($1, 'academic_identity_auto_linked', $2, $3::jsonb, $4)
    `,
      [actorUserId, entity, JSON.stringify({ identityId }), JSON.stringify({ authUserId: match.auth_user_id })]
    );
  }
};

const removeStaleAutomaticLinks = async (
  client: Pick<Client, "query">,
  entity: "teacher" | "student",
  matches: readonly IdentityMatch[],
  actorUserId: string,
  authUserId: string | null
): Promise<void> => {
  const table = entity === "teacher" ? "teacher_auth_links" : "student_auth_links";
  const identityColumn = entity === "teacher" ? "teacher_id" : "student_id";
  const validPairs = matches
    .filter((match) => match.candidate_count === 1 && match.candidate_ids[0])
    .map((match) => ({ auth_user_id: match.auth_user_id, identity_id: match.candidate_ids[0] }));
  const stale = await client.query<{ auth_user_id: string; identity_id: string }>(
    `
    DELETE FROM cntxt.${table} link
    WHERE link.link_source = 'automatic' AND ($1::text IS NULL OR link.auth_user_id = $1)
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_to_recordset($2::jsonb) AS eligible(auth_user_id text, identity_id text)
        WHERE eligible.auth_user_id = link.auth_user_id AND eligible.identity_id = link.${identityColumn}
      )
    RETURNING link.auth_user_id, link.${identityColumn} AS identity_id
  `,
    [authUserId, JSON.stringify(validPairs)]
  );
  for (const link of stale.rows) {
    await client.query(
      `
      INSERT INTO cntxt.academic_admin_audit (actor_user_id, action, entity_type, entity_key, old_value)
      VALUES ($1, 'academic_identity_auto_unlinked', $2, $3::jsonb, $4)
    `,
      [
        actorUserId,
        entity,
        JSON.stringify({ identityId: link.identity_id }),
        JSON.stringify({ authUserId: link.auth_user_id })
      ]
    );
  }
};

export const reconcileAcademicIdentities = async (
  client: Pick<Client, "query">,
  actorUserId: string,
  allowedDomains: readonly string[],
  authUserId: string | null = null
): Promise<void> => {
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [RECONCILIATION_LOCK]);
  const teachers = await teacherMatches(client, authUserId, allowedDomains);
  await removeStaleAutomaticLinks(client, "teacher", teachers.rows, actorUserId, authUserId);
  await reconcileMatches(client, teachers.rows, actorUserId, "teacher");
  const students = await studentMatches(client, authUserId, allowedDomains);
  await removeStaleAutomaticLinks(client, "student", students.rows, actorUserId, authUserId);
  await reconcileMatches(client, students.rows, actorUserId, "student");
};

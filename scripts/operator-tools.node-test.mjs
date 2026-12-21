import test from "node:test";
import assert from "node:assert/strict";
import {
  assertExecutionGuard,
  boundedLimit,
  buildModerationActionPlan,
  buildPublicContentDecisionPlan,
  decodeCursor,
  documentName,
  encodeCursor,
  encodeFirestoreFields,
  formatModerationCase,
  formatPublicContent,
  moderationContentTarget,
  parseFlags,
  reportModerationCaseId,
} from "./lib/firebase-operator-tools.mjs";

const projectId = "virtualartplattform";
const reportId = "a".repeat(64);
const caseId = "b".repeat(64);
const timestamp = "2026-09-02T10:00:00.000Z";

function raw(relativePath, data, updateTime = "2026-09-02T09:00:00.000Z") {
  return {
    name: documentName(projectId, relativePath),
    fields: encodeFirestoreFields(data),
    createTime: "2026-09-01T09:00:00.000Z",
    updateTime,
  };
}

test("operator flags and bounds reject ambiguous input", () => {
  assert.deepEqual(parseFlags(["--kind", "spaces", "--include-content"], {
    kind: "value",
    "include-content": "boolean",
  }), { kind: "spaces", "include-content": true });
  assert.throws(() => parseFlags(["--kind", "spaces", "--kind", "posts"], { kind: "value" }), /Duplicate/);
  assert.equal(boundedLimit("100"), 100);
  assert.throws(() => boundedLimit("101"), /1 to 100/);
});

test("opaque cursors are project-bound", () => {
  const name = documentName(projectId, "galleries/example-space");
  const cursor = encodeCursor(name);
  assert.equal(decodeCursor(cursor, projectId), name);
  assert.throws(() => decodeCursor(cursor, "another-project"), /does not belong/);
});

test("public review hides content unless explicitly requested", () => {
  const gallery = raw("galleries/example-space", {
    title: "Private working title",
    artist: "Artist Name",
    visibility: "public",
    lifecycleStatus: "active",
    expiresAt: "2099-01-01T00:00:00.000Z",
    revision: 2,
    artworks: [{ id: "work-1", title: "Public work", description: "Wall text", storagePath: "published/owner/example-space/artworks/1.webp" }],
    discoverEligible: true,
    exploreListed: true,
  });
  const safe = formatPublicContent("spaces", gallery);
  assert.equal(safe.title, undefined);
  assert.equal(safe.artist, undefined);
  assert.equal(safe.artworks, undefined);
  assert.match(safe.contentFingerprint, /^[a-f0-9]{64}$/);
  const explicit = formatPublicContent("spaces", gallery, { includeContent: true });
  assert.equal(explicit.title, "Private working title");
  assert.equal(explicit.artist, "Artist Name");
  assert.equal(explicit.artworks[0].description, "Wall text");
});

test("public review includes compatibility-public legacy Spaces while excluding non-public HTML delivery", () => {
  const legacyData = {
    schemaVersion: 2,
    title: "Archive of Light",
    artist: "Studio North",
    lifecycleStatus: "active",
    expiresAt: "2099-01-01T00:00:00.000Z",
    artworks: [{ storagePath: "published/owner/legacy-space/artworks/1.webp" }],
    discoverEligible: false,
  };
  const legacy = raw("galleries/legacy-space", legacyData);
  const reviewed = formatPublicContent("spaces", legacy);
  assert.equal(reviewed.revision, 1);
  assert.doesNotThrow(() => buildPublicContentDecisionPlan({
    projectId,
    kind: "space",
    targetId: "legacy-space",
    decision: "approve",
    reasonCode: "reviewed-production",
    operatorId: "operator.one",
    occurredAt: timestamp,
    eventId: "event123",
    rawTarget: legacy,
    rawReview: null,
    expectedGate: "pending",
    expectedUpdateTime: legacy.updateTime,
    expectedFingerprint: reviewed.contentFingerprint,
    expectedRevision: 1,
  }));

  const explicitlyPrivate = raw("galleries/private-legacy-space", {
    ...legacyData,
    visibility: "private",
  });
  assert.equal(formatPublicContent("spaces", explicitlyPrivate), null);
});

test("public-content approval binds exact Space revision, fingerprint, and update time", () => {
  const gallery = raw("galleries/example-space", {
    title: "Material Futures",
    artist: "Studio North",
    visibility: "public",
    lifecycleStatus: "active",
    expiresAt: "2099-01-01T00:00:00.000Z",
    revision: 2,
    artworks: [{ id: "work-1", storagePath: "published/owner/example-space/artworks/1.webp" }],
    discoverEligible: false,
  });
  const reviewed = formatPublicContent("spaces", gallery);
  const plan = buildPublicContentDecisionPlan({
    projectId,
    kind: "space",
    targetId: "example-space",
    decision: "approve",
    reasonCode: "reviewed-production",
    operatorId: "operator.one",
    occurredAt: timestamp,
    eventId: "event123",
    rawTarget: gallery,
    rawReview: null,
    expectedGate: "pending",
    expectedUpdateTime: gallery.updateTime,
    expectedFingerprint: reviewed.contentFingerprint,
    expectedRevision: 2,
  });
  assert.equal(plan.writes.length, 3);
  assert.equal(plan.writes[0].update.fields.discoverEligible.booleanValue, true);
  assert.deepEqual(plan.writes[0].currentDocument, { updateTime: gallery.updateTime });
  assert.deepEqual(plan.writes[1].currentDocument, { exists: false });
  assert.deepEqual(plan.writes[2].currentDocument, { exists: false });
  assert.equal(JSON.stringify(plan).includes("Material Futures"), false);
});

test("public-content approval refuses a stale review or placeholder Space", () => {
  const gallery = raw("galleries/example-space", {
    title: "Untitled exhibition",
    artist: "Your name",
    visibility: "public",
    lifecycleStatus: "active",
    expiresAt: "2099-01-01T00:00:00.000Z",
    revision: 1,
    artworks: [{ storagePath: "published/owner/example-space/artworks/1.webp" }],
    discoverEligible: false,
  });
  const reviewed = formatPublicContent("spaces", gallery);
  const input = {
    projectId,
    kind: "space",
    targetId: "example-space",
    decision: "approve",
    reasonCode: "reviewed-production",
    operatorId: "operator.one",
    occurredAt: timestamp,
    eventId: "event123",
    rawTarget: gallery,
    rawReview: null,
    expectedGate: "pending",
    expectedUpdateTime: gallery.updateTime,
    expectedFingerprint: reviewed.contentFingerprint,
    expectedRevision: 1,
  };
  assert.throws(() => buildPublicContentDecisionPlan({
    ...input,
    expectedUpdateTime: "2026-09-02T08:59:59.000Z",
  }), /update-time mismatch/);
  assert.throws(() => buildPublicContentDecisionPlan(input), /non-placeholder/);
});

test("public-content approval uses the same narrow QA boundary as public delivery", () => {
  const base = {
    title: "Material Futures",
    artist: "Studio North",
    visibility: "public",
    lifecycleStatus: "active",
    expiresAt: "2099-01-01T00:00:00.000Z",
    revision: 1,
    artworks: [{ storagePath: "published/owner/example-space/artworks/1.webp" }],
    discoverEligible: false,
  };
  const planFor = (overrides) => {
    const gallery = raw("galleries/example-space", { ...base, ...overrides });
    const reviewed = formatPublicContent("spaces", gallery);
    return () => buildPublicContentDecisionPlan({
      projectId,
      kind: "space",
      targetId: "example-space",
      decision: "approve",
      reasonCode: "reviewed-production",
      operatorId: "operator.one",
      occurredAt: timestamp,
      eventId: "event123",
      rawTarget: gallery,
      rawReview: null,
      expectedGate: "pending",
      expectedUpdateTime: gallery.updateTime,
      expectedFingerprint: reviewed.contentFingerprint,
      expectedRevision: 1,
    });
  };

  for (const overrides of [
    { title: "PAvilion test", artist: "LIEUVA sample collection" },
    { title: "Untitled Space", artist: "Your name 2" },
  ]) assert.throws(planFor(overrides), /non-placeholder/);

  for (const title of [
    "The Turing Test",
    "Test Patterns: Light and Memory",
    "Protest Forms",
    "Testament to Light",
    "The Gallery Test",
    "Pavilion of Memory",
    "Pavilion Test",
    "Demo Tape",
    "space123",
    "TEST-004",
    "Untitled Exhibition",
  ]) assert.doesNotThrow(planFor({ title }));
  for (const artist of ["Test Dept", "Demo Tapes Studio"])
    assert.doesNotThrow(planFor({ artist }));
  assert.doesNotThrow(planFor({ title: "A", artist: "B" }));
});

test("moderation queue projection exposes case metadata but no reporter identity", () => {
  const moderationCase = raw(`moderationCases/${caseId}`, {
    targetKind: "creator-post",
    target: { creatorId: "creator456", postId: "post789" },
    status: "received",
    priority: "high",
    sourceReportIds: [reportId],
    reportCount: 1,
    newReportPending: true,
    openedAt: new Date("2026-09-01T10:00:00.000Z"),
    reporterAccountId: "must-not-leak",
    version: 1,
  });
  const record = formatModerationCase(moderationCase);
  assert.equal(record.caseId, caseId);
  assert.deepEqual(record.sourceReportIds, [reportId]);
  assert.equal(record.newReportPending, true);
  assert.equal(JSON.stringify(record).includes("must-not-leak"), false);
});

test("remove-post plan is bounded, atomic, and contains no post body", () => {
  const report = raw(`creatorReports/${reportId}`, {
    reporterCreatorId: "reporter123",
    targetCreatorId: "creator456",
    postId: "post789",
    reason: "spam",
    status: "open",
    caseId,
    createdAt: new Date("2026-09-01T10:00:00.000Z"),
    schemaVersion: 1,
  });
  const post = raw("creatorAccounts/creator456/posts/post789", {
    body: "Content must never enter the action plan.",
    moderationStatus: "published",
  });
  const plan = buildModerationActionPlan({
    projectId,
    action: "remove-post",
    decisionCode: "spam",
    operatorId: "operator.one",
    occurredAt: timestamp,
    eventId: "event123",
    caseId,
    rawCase: raw(`moderationCases/${caseId}`, {
      targetKind: "creator-post",
      target: { creatorId: "creator456", postId: "post789" },
      status: "received",
      openedAt: new Date("2026-09-01T10:00:00.000Z"),
      version: 1,
    }),
    rawReport: report,
    rawTarget: post,
    expectedCaseVersion: 1,
    expectedReportStatus: "open",
  });
  assert.equal(plan.writes.length, 4);
  assert.equal(plan.summary.writeCount, 4);
  assert.equal(JSON.stringify(plan).includes("Content must never"), false);
  assert.equal(plan.writes[2].update.fields.newReportPending.booleanValue, false);
  assert.deepEqual(plan.writes[0].updateMask.fieldPaths, [
    "moderationCaseId",
    "moderationDecisionCode",
    "moderationStatus",
    "moderationUpdatedAt",
  ]);
  assert.deepEqual(plan.writes[0].currentDocument, { updateTime: post.updateTime });
  assert.equal(plan.writes[0].update.fields.moderationUpdatedAt.timestampValue, timestamp);
  assert.deepEqual(plan.writes.at(-1).currentDocument, { exists: false });
});

test("comment decisions resolve only the reported author and comment", () => {
  const fields = {
    targetKind: "creator-comment", targetCreatorId: "sam", postCreatorId: "mara",
    postId: "post789", commentId: "reply01", caseId, status: "open",
  };
  const { path, target } = moderationContentTarget(fields);
  assert.equal(path, "creatorAccounts/mara/posts/post789/comments/reply01");
  assert.throws(() => moderationContentTarget({ ...fields, targetKind: undefined }), /Unrecognized/);
  const input = {
    projectId, caseId, action: "remove-comment", operatorId: "operator.one",
    decisionCode: "spam", occurredAt: timestamp, eventId: "event123",
    rawCase: raw(`moderationCases/${caseId}`, {
      targetKind: fields.targetKind, target, version: 1, status: "received",
    }),
    rawReport: raw(`creatorReports/${reportId}`, fields),
    rawTarget: raw(path, { body: "Private evidence", authorCreatorId: "sam" }),
    expectedCaseVersion: 1, expectedReportStatus: "open",
  };
  const plan = buildModerationActionPlan(input);
  assert.equal(plan.writes[0].update.name, documentName(projectId, path));
  assert.equal(plan.writes[0].update.fields.moderationStatus.stringValue, "removed");
  assert.equal(JSON.stringify(plan).includes("Private evidence"), false);
  assert.throws(() => buildModerationActionPlan({ ...input, action: "remove-post" }), /report target/);
  assert.throws(() => buildModerationActionPlan({ ...input, rawTarget: raw(path, { authorCreatorId: "mara" }) }), /author/);
  assert.throws(() => buildModerationActionPlan({ ...input, rawTarget: raw("creatorAccounts/mara/posts/post789", {}) }), /path/);
  assert.equal(buildModerationActionPlan({ ...input, action: "close-report" }).writes.length, 3);
  assert.equal(buildModerationActionPlan({ ...input,
    action: "restore-comment", rawTarget: raw(path, { authorCreatorId: "sam", moderationStatus: "removed" }),
  }).writes[0].update.fields.moderationStatus.stringValue, "published");
});

test("report action refuses status races", () => {
  const report = raw(`creatorReports/${reportId}`, {
    reporterCreatorId: "reporter123",
    targetCreatorId: "creator456",
    postId: "post789",
    reason: "other",
    status: "closed",
    caseId,
  });
  assert.throws(() => buildModerationActionPlan({
    projectId,
    action: "close-report",
    decisionCode: "no-violation",
    operatorId: "operator.one",
    occurredAt: timestamp,
    eventId: "event123",
    caseId,
    rawCase: raw(`moderationCases/${caseId}`, {
      targetKind: "creator-post",
      target: { creatorId: "creator456", postId: "post789" },
      status: "closed",
      openedAt: new Date("2026-09-01T10:00:00.000Z"),
      version: 2,
    }),
    rawReport: report,
    expectedCaseVersion: 2,
    expectedReportStatus: "open",
  }), /status mismatch/);
});

test("report actions use the persisted case and reject a mismatched assertion", () => {
  const report = raw(`creatorReports/${reportId}`, {
    targetCreatorId: "creator456",
    postId: "post789",
    status: "open",
    caseId,
  });
  assert.equal(reportModerationCaseId(report), caseId);
  assert.throws(() => reportModerationCaseId(report, "wrong-case"), /does not match/);
});

test("Space demotion changes only the compatibility moderation switch", () => {
  const gallery = raw("galleries/example-space", {
    title: "Example",
    visibility: "public",
    discoverEligible: true,
  });
  const plan = buildModerationActionPlan({
    projectId,
    action: "demote-space",
    decisionCode: "rights",
    operatorId: "operator.one",
    occurredAt: timestamp,
    eventId: "event123",
    caseId: "case-example-space",
    rawTarget: gallery,
    expectedCaseVersion: 0,
    expectedDiscover: "eligible",
  });
  assert.deepEqual(plan.writes[0].updateMask.fieldPaths, ["discoverEligible"]);
  assert.equal(plan.writes[0].update.fields.discoverEligible.booleanValue, false);
  assert.deepEqual(plan.writes[0].currentDocument, { updateTime: gallery.updateTime });
});

test("execute mode requires exact project confirmation", () => {
  assert.doesNotThrow(() => assertExecutionGuard({ execute: false, projectId }));
  assert.throws(() => assertExecutionGuard({
    execute: true,
    confirmProject: "wrong-project",
    projectId,
  }), /exact FIREBASE_PROJECT_ID/);
  assert.doesNotThrow(() => assertExecutionGuard({
    execute: true,
    confirmProject: projectId,
    projectId,
  }));
});

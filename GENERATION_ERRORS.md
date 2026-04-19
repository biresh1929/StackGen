# StackGen Generation Error Log

Each entry: error class, root cause, fix applied, status.

---

## [FIXED] DuplicateColumnError: `<col>` already present in table

**Symptom:** `DuplicateColumnError: member_id already present in table 'payments'`  
**Root cause:** Entity declares an explicit `memberId: uuid` field AND the relationship FK generator also adds `member_id` column.  
**Fix:** Build `existingCols` set from entity fields before FK injection. Skip FK column if already present.  
**Files:** `src/generators/database/index.ts` — `generateModelFile`, `generateCreateTable`

---

## [FIXED] DuplicateTable: `relation "X" already exists`

**Symptom:** `DuplicateTable: relation "attendances" already exists`  
**Root cause:** Many-to-many with `through: Attendance`, but `Attendance` is also a real entity. Junction table generator tried to create `attendances` table twice.  
**Fix:** `buildJunctionEntities()` skips junction when `junctionName.toLowerCase()` matches an existing entity name.  
**Files:** `src/generators/database/index.ts` — `buildJunctionEntities`

---

## [FIXED] Python reserved word as relationship attribute name

**Symptom:** SQLAlchemy model contains `class = relationship(...)` — SyntaxError at runtime.  
**Root cause:** Entity named `Class_` → stripped underscore → `class` which is a Python keyword.  
**Fix:** Added `PYTHON_RESERVED` set; `relAttrName()` suffixes `_ref` when name is reserved.  
**Files:** `src/generators/database/index.ts` — `relAttrName`, `PYTHON_RESERVED`

---

## [FIXED] Enum type name collision in PostgreSQL

**Symptom:** `ERROR: type "member_status_enum" already exists`  
**Root cause:** Two entities whose names combine to the same snake_case produced identical PostgreSQL enum type names.  
**Fix:** Use `tableNameFor(entityName)` (pluralized table name) as enum name prefix instead of raw entity name. Must be identical in both model file and migration.  
**Files:** `src/generators/database/index.ts`, `src/generators/shared.ts`

---

## [FIXED] Duplicate relationship declarations

**Symptom:** Duplicate FK columns in migration SQL; duplicate seed assignments.  
**Root cause:** LLM sometimes generates duplicate relationship entries in spec. `spec.relationships` was used raw without deduplication.  
**Fix:** Added `deduplicateRelationships()` called before model, migration, and seed generation.  
**Files:** `src/generators/database/index.ts`

---

## [FIXED] UUID FK fields missing `ForeignKey()` constraint

**Symptom:** SQLAlchemy relationship fails because `memberId` column has no FK constraint.  
**Root cause:** Entity explicitly declared `memberId: uuid`, so the field became a plain `Column(UUID, default=uuid.uuid4)` without `ForeignKey('members.id')`.  
**Fix:** Build `fkMap` (colName → refTable) from inbound relationships. Pass to `generateColumn()` to inject `ForeignKey()` when the field matches a FK column.  
**Files:** `src/generators/database/index.ts` — `generateModelFile`, `generateColumn`

---

## [FIXED] Error message string mangling

**Symptom:** UI shows "TypeFailed to fetch" instead of "TypeError: Failed to fetch"  
**Root cause:** `String(e).replace('Error: ', '')` stripped `Error:` from `TypeError:`, leaving `Type`.  
**Fix:** `e instanceof Error ? e.message : String(e)` in Login, Register pages.  
**Files:** `src/generators/frontend/index.ts` — `genLoginPage`, `genRegisterPage`

---

## [FIXED] LandingPage prop mismatch causing Docker build failure

**Symptom:** `error TS2322: Property 'onLogin' does not exist on type 'IntrinsicAttributes & LandingPageProps'`  
**Root cause:** Template `LandingPage` was changed to accept `onLogin` but the AI-generated LandingPage (from codegen prompt) still declared `onGuest`. App template passed `onLogin` — mismatch.  
**Fix:** Reverted everything to `onGuest: () => void` consistently: codegen prompt, template LandingPage, and App component all agree.  
**Pattern:** When template and LLM-generated versions of the same component must share a prop contract, the codegen prompt and the template must be updated together.  
**Files:** `src/generators/frontend/index.ts` — `genApp`, `genLandingPage`; `src/generators/frontend/codegen.ts` — landing page prompt

---

## [FIXED] LLM-generated DashboardPage uses entity names as TypeScript types

**Symptom:** `error TS2304: Cannot find name 'Employee'`, `Cannot find name 'Shift'` etc. in DashboardPage.tsx  
**Root cause:** Dashboard prompt described endpoints as `{ items: Employee[], total: number }` and said `NEVER use 'any'`. LLM invented `Employee`, `Shift`, etc. as TS types — but no interface or import defined them.  
**Fix:** Changed endpoint descriptions to `any[]`; updated TypeScript rules to explicitly say "use any[] for API item arrays — never use entity names as types".  
**Files:** `src/generators/frontend/codegen.ts` — dashboard prompt, repair prompt

---

## [FIXED] DashboardPage/LandingPage repair loop has no template fallback

**Symptom:** Dashboard fails Docker `tsc` even after "repair succeeded" locally. No "LLM repair failed" message emitted for DashboardPage.  
**Root cause:** The repair loop matched filenames with regex `^(\w+?)(Detail)?Page\.tsx$` and extracted `entityName`. For `DashboardPage.tsx`, `entityName = 'Dashboard'` which matches no entity in `spec.entities`, so `if (entity)` was false — the template fallback was silently skipped. The broken AI file stayed on disk.  
**Fix:**  
  1. Extracted a `writeTemplateFallback(fileName)` helper that handles `DashboardPage.tsx`, `LandingPage.tsx`, and entity pages separately.  
  2. Added `generateTemplateDashboard` and `generateTemplateLanding` exports to `frontend/index.ts`.  
  3. Added a final **clean sweep** `runTsc()` pass after all per-file repairs — force-replaces any still-broken files with templates before Docker runs.  
**Files:** `src/generators/index.ts`, `src/generators/frontend/index.ts`

---

## [OPEN] Groq TPM rate limit exhausted mid-codegen

**Symptom:** `[Groq 429] Rate limit reached ... Limit 12000, Used 9715, Requested 3454`. Last 1-2 pages fall back to templates.  
**Root cause:** 5 LLM calls × ~2.5K tokens = ~12.5K tokens/min, just over the 12K TPM free tier limit.  
**Workaround:** Falls back to template. No data loss, generation completes.  
**Potential fix:** Add ~10s inter-call delay between codegen calls to stay under TPM.

---

## [FIXED] Frontend Docker build fails: `box-sizing-border` invalid Tailwind class

**Symptom:** `[postcss] The 'box-sizing-border' class does not exist` — Docker build exits code 1 in frontend builder step.  
**Root cause:** `genIndexCss()` generated `@apply border-border box-sizing-border;` — `box-sizing-border` is not a valid Tailwind utility class.  
**Fix:** Changed to `@apply border-border; box-sizing: border-box;` (plain CSS property for box-sizing).  
**Files:** `src/generators/frontend/index.ts` — `genIndexCss`

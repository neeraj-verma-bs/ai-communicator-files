# RoleLens V1 — Product Spec for Design

What to design for the MVP: every persona, screen, field, action, state and rule.

**Sources:**
- SOW RL/SOW/BST/2026/001 v1.1: the 13 scope areas, PoC requirements, and Annexure A (features by persona)
- Discovery call transcripts
- The clickable prototype (`../prototypes/rolelens-prototype.html`)

**Labels used in this document:**
- Unmarked items are in the SOW.
- **(proposed)** marks a detail the SOW implies but doesn't spell out. Confirm it at the M1 workshop.
- **(later)** marks something out of MVP scope that the design should leave room for, without designing it now.

---

## 0. Design principles (non-negotiable product rules)

1. **AI drafts, people decide.**
   - Every AI output is visibly a *draft* until a human approves it.
   - The decision is always a human action.
   - Never phrase AI output as a verdict ("Hire X"). Use "AI suggestion · advisory".
2. **Show where everything comes from.** Every AI claim shows its type and source:

   | Type | Meaning |
   |---|---|
   | User-provided | Came from intake or uploaded documents |
   | External | Came from a public source (website, annual report, news) |
   | Inferred | AI reasoning from sources |
   | Assumed | No source; needs confirmation |

   Each claim also has a clickable source reference where one exists.
3. **AI content and human-approved content must look different.**
   - Draft, edited and approved states, plus the version number, are always visible on an artefact.
   - Approved artefacts look **locked**.
4. **Scores are explainable.**
   - Weighted scores, knockouts and thresholds are plain rules, never AI.
   - The UI always shows *why* a candidate has a status ("Regulatory 2.0 is below the knockout minimum of 3").
5. **Interviewers judge independently.** An interviewer never sees other interviewers' ratings for the same candidate. This applies at least before they submit **(proposed: after submitting too)**.
6. **Each persona sees only what it needs.** Hidden beats disabled. Disabled is acceptable where it teaches the flow, with a tooltip saying who can do it.
7. **Strict tenant separation.** A user belongs to one organisation. There is no organisation switcher for client users. Platform admins never see hiring data.
8. **Desktop-first, responsive.**
   - Primary use is laptop/desktop at 1280–1440px.
   - Tablet must work.
   - Mobile is "readable and usable", with the interviewer rating sheet as the priority.
9. **Accessibility:** WCAG 2.1 AA, keyboard navigable. Status is never conveyed by colour alone.
10. **Brand:** the platform must feel consistent with the RoleLens marketing website, whose look comes from the same design agency.

---

## 1. Personas & access

| Persona | Primary job in the product | Sees |
|---|---|---|
| **Platform Admin** (RoleLens staff) | Onboard and manage client organisations | Organisations, their client admins. No hiring data |
| **Client Admin / TA Lead** | Manage their organisation's users and roles; oversee jobs | Client dashboard, users, roles & permissions, all jobs (status level) |
| **Recruiter / TA User** | Create hiring requests and context, run the AI, set up candidates and interviewers, track progress | Their roles, all artefacts (read-only, plus regenerate), candidates, evaluation summaries, reports |
| **Hiring Manager** | Add business context, review/edit/approve artefacts, set scoring rules, evaluate as an interviewer, decide | Everything for their roles |
| **Interviewer / Assessor** | Evaluate assigned candidates using the kit | Their assignments, the candidate's documents, their kit, their own rating sheet |
| **Leadership / CHRO** | Oversight; approve or reject final hiring decisions | Pipeline dashboard, decision dashboard, briefs, approval and audit trails |

### Permission matrix (capabilities)

| Capability | Platform Admin | Client Admin | Recruiter | Hiring Manager | Interviewer | CHRO |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| Create/activate organisations, add client admins | ✓ | | | | | |
| Invite/edit/deactivate users, assign roles | | ✓ | | | | |
| Create custom roles and permissions *(scope to confirm)* | | ✓ | | | | |
| View all jobs & status | | ✓ | own | own | | ✓ |
| Create hiring request, org context, JD | | | ✓ | ✓ *(proposed)* | | |
| Add business context / team context | | | ✓ | ✓ | | |
| Submit for AI analysis, regenerate | | | ✓ | ✓ | | |
| Edit AI artefacts, add manual notes | | | | ✓ | | |
| Approve / reject artefacts | | | | ✓ | | |
| Configure weights, knockouts, thresholds | | | | ✓ | | |
| Create candidates, attach docs, assign interviewers, add external evidence | | | ✓ | view | | |
| Fill and submit own rating sheet | | | | ✓ | ✓ | |
| View all rating sheets and evaluation summary | | | ✓ | ✓ | | ✓ |
| Unlock a submitted rating sheet *(proposed)* | | | | ✓ | | |
| Capture & submit final hiring decision | | | | ✓ | | |
| Approve / reject candidate (final) | | | | | | ✓ |
| Generate / approve readiness brief | | | | ✓ | | view |
| Share readiness brief | | | | ✓ | | |
| Reports & PDF export | | ✓ *(proposed: summary only)* | ✓ | ✓ | | ✓ |
| Audit trail / approval timeline | | ✓ | | ✓ | | ✓ |
| Ask Rolie | | | ✓ | ✓ | ✓ | ✓ |

---

## 2. Core objects & status vocabulary

Design one consistent badge set for these statuses. Each status needs a label, colour, icon and tooltip text.

### Organisation
`Onboarding` → `Active` ⇄ `Inactive`

### User
`Invited` → `Active` ⇄ `Deactivated`

### Role (a hiring request / job) *(proposed lifecycle)*
| Status | Meaning |
|---|---|
| `Draft` | Intake started, not submitted |
| `Generating` | AI analysis running |
| `In review` | Artefacts generated; some not yet approved |
| `Ready to interview` | Competency map and interview kit approved |
| `Interviewing` | At least one candidate assigned |
| `Decision pending` | HM submitted a decision; awaiting CHRO |
| `Filled` | Decision approved |
| `On hold` / `Cancelled` | Manual *(proposed)* |

### AI artefact
There are five: Role Intelligence Brief, Hiring Strategy Blueprint, Competency Framework, Interview Kit and Readiness Brief. The Decision Brief is a sixth, human-authored document.

| Status | Visual cue |
|---|---|
| `Not started` | Grey |
| `Generating…` | Progress, with the current step name |
| `Generation failed` | Error + Retry |
| `AI draft vN` | Draft styling |
| `Edited draft vN` | Draft styling + "edited by X" |
| `Approved vN` | Locked styling, approver and date |
| `Rejected vN` | Error styling, reason |

Every artefact has a **version history**. Each entry records:
- version number
- who did it: AI (generated, regenerated with an instruction) or a named human (edited, approved, rejected, reopened)
- when it happened
- any comment

### Claim (inside AI artefacts)
- **Type tag:** User-provided / External / Inferred / Assumed
- **Source references:** 0..n
- **Edited flag:** shown when a human changed the text
- **Held back:** the verifier found the claim unsupported. It's kept out of the artefact until a human confirms or discards it, and shows a confidence %.

### Information gap
An AI question about missing information, e.g. "Salary band not provided". States: `Open` → `Answered` (the answer becomes a User-provided claim) / `Dismissed` *(proposed)*.

### Candidate
`Added` → `Assigned` → `Interviewing` → `Evaluated` → `Offer pending approval` → `Offer approved` | `Offer rejected`. Also `Withdrawn` from any state.

### Rating sheet (one per interviewer per candidate)
`Not started` → `Draft` → `Submitted · locked` → (`Unlocked` by HM → `Draft`)

### Evaluation outcome (rule-based, per candidate)
| Outcome | Rule |
|---|---|
| `Meets threshold` | Weighted score ≥ threshold and all knockouts passed |
| `Below threshold` | Weighted score < threshold |
| `Knocked out` | A knockout competency is below its minimum (overrides the score) |
| `Incomplete evidence` | Sheets not yet submitted, or a knockout competency not assessed |

### Recommendation (per rating sheet)
`Strong hire` / `Hire` / `No hire` / `Strong no hire` *(proposed scale; confirm whether "Hold" is needed)*

### Confidence (per rating sheet)
`Low` / `Medium` / `High`

### Rating scale (per competency framework)
- Default is **1–5 with anchors at 1, 3 and 5**.
- The HM can modify the scale and its anchors.
- Design a scale editor and a scale display.

### Decision
`Draft` → `Pending CHRO approval` → `Approved` | `Rejected` (the HM can then submit a new decision)

---

## 3. Information architecture & navigation

### App shell
- **Top bar:**
  - product logo
  - organisation name (static, for client users)
  - global "New hiring request" button (Recruiter/HM)
  - Ask Rolie button
  - user menu: profile, change password, logout
- **Left navigation:** depends on persona (below). Collapsible.
- **Role workspace:** opening a role shows a **role header** containing:
  - role title, department, HM, status
  - artefact progress tracker
  - tabs for the steps
- **Notifications centre** *(later)*: not in the SOW. Use email plus in-app status for now. Confirm whether a bell icon is wanted.
- **Global search** *(later)*.

### Left navigation per persona

| Persona | Navigation items |
|---|---|
| Platform Admin | Organisations |
| Client Admin | Dashboard · Users · Roles & permissions · Jobs · Reports · Audit |
| Recruiter | Dashboard · Roles (jobs) · Candidates *(cross-role list, proposed)* · Reports |
| Hiring Manager | Dashboard (my approvals) · Roles · Reports · Audit |
| Interviewer | My assignments |
| CHRO | Pipeline dashboard · Decisions awaiting approval · Roles · Reports · Audit |

### Role workspace tabs (in workflow order)

| # | Tab |
|---|---|
| 1 | Intake |
| 2 | Role Intelligence |
| 3 | Hiring Strategy |
| 4 | Competency Map |
| 5 | Interview Kit |
| 6 | Candidates |
| 7 | Evaluations |
| 8 | Decision |
| 9 | Readiness Brief |
| — | Activity (audit) |

Each tab shows a status dot: not started, draft, approved, rejected. Tabs a persona can't use are hidden.

---

## 4. Screen inventory

| ID | Screen | Personas |
|---|---|---|
| **A1** | Login | All |
| A2 | Forgot password | All |
| A3 | Reset password (from email link) | All |
| A4 | Accept invite / set password | All (new users) |
| A5 | Change password | All |
| A6 | Session timeout warning + expired | All |
| A7 | Profile | All |
| **P1** | Organisations list | Platform Admin |
| P2 | Create organisation | Platform Admin |
| P3 | Organisation detail (client admins, status) | Platform Admin |
| **C1** | Client dashboard | Client Admin |
| C2 | User directory | Client Admin |
| C3 | Invite / create user | Client Admin |
| C4 | Edit user | Client Admin |
| C5 | Roles & permissions (list + editor) | Client Admin |
| C6 | All jobs (list) + job status detail | Client Admin, CHRO |
| **H1** | Recruiter dashboard | Recruiter |
| H2 | Hiring Manager dashboard | HM |
| H3 | Roles list | Recruiter, HM |
| **I1** | New hiring request: intake wizard | Recruiter, HM |
| I2 | Intake summary (review & submit) | Recruiter, HM |
| I3 | AI generation in progress | Recruiter, HM |
| **R1** | Role Intelligence Brief | Recruiter (view), HM, CHRO (view) |
| **S1** | Hiring Strategy Blueprint | Recruiter (view), HM |
| **F1** | Competency Framework | Recruiter (view), HM |
| **K1** | Interview & Assessment Kit (builder view) | Recruiter (view), HM |
| K2 | Interview Kit (interviewer view: own rounds only) | Interviewer |
| **N1** | Candidates for role (list + progress) | Recruiter, HM |
| N2 | Add / edit candidate | Recruiter |
| N3 | Candidate record (profile, docs, status, assignments, external evidence) | Recruiter, HM, CHRO |
| N4 | Interviewer assignment (matrix / per candidate) | Recruiter |
| N5 | External assessment: add result | Recruiter |
| N6 | Candidate evaluation summary | Recruiter, HM, CHRO |
| **E1** | My assignments | Interviewer |
| E2 | Evaluation form (rating sheet) | Interviewer, HM |
| E3 | Review before submit | Interviewer, HM |
| E4 | Submitted sheet (read-only) | Interviewer, HM, Recruiter |
| **D1** | Decision dashboard | HM, CHRO |
| D2 | Candidate comparison deep-dive | HM, CHRO |
| D3 | Capture final decision | HM |
| D4 | Decision brief | HM, CHRO |
| D5 | CHRO approval | CHRO |
| **B1** | 30/60/90-day Readiness Brief | HM, CHRO (view) |
| B2 | Share readiness brief | HM |
| **L1** | Hiring pipeline dashboard + metrics | CHRO |
| L2 | Candidate full history | CHRO |
| **G1** | Governance: artefacts, approval/rejection history, approval timeline, comments | HM, Recruiter (status), CHRO |
| G2 | Reports & export | Recruiter, HM, CHRO, Client Admin |
| G3 | Audit log | Client Admin, HM, CHRO |
| **Q1** | Ask Rolie panel | Recruiter, HM, Interviewer, CHRO |
| Q2 | Ask Rolie conversation history | Same |
| **X** | System states: 404, no access, error, maintenance | All |

Modals and drawers that appear across screens:
- Regenerate with instruction
- Reject with reason
- Version history
- Source preview
- Confirm destructive action
- Unsaved changes
- File upload

---

## 5. Screen specifications

### A. Authentication & account

**A1 Login**
- **Fields:** work email, password, "Show password" toggle
- **Actions:** Log in; Forgot password
- **States:**
  - wrong credentials (generic message)
  - account deactivated ("Contact your administrator")
  - organisation inactive
  - locked after N attempts *(proposed)*
- **Notes:**
  - Leave room for "Sign in with SSO" *(later)*.
  - No self-signup: users are invited.

**A2 Forgot password**
- Email field; Send link.
- The confirmation is always neutral: "If an account exists, we've sent a link".

**A3 Reset password**
- New password + confirm, with a live password-rules checklist
- States: expired or used link

**A4 Accept invite**
- Shows who invited you, your organisation and your role.
- Set name and password; accept terms and privacy notice.
- **First-login welcome:** a short orientation for your persona *(proposed)*.

**A5 Change password**
- Current, new and confirm fields.

**A6 Session timeout**
- A warning modal 2 minutes before expiry, with "Stay signed in".
- An expired screen that returns you to where you were after logging in.
- Protect unsaved rating sheets and edits: autosave the draft.

**A7 Profile**
- Name, email (read-only), role(s), organisation
- Change password link
- Logout

---

### P. Platform Admin

**P1 Organisations list**

| Column | Content |
|---|---|
| Organisation | Name, created date |
| Plan / isolation tier | Standard (logical) / Enterprise (physical) *(later)* |
| Hosting region | |
| Client admin(s) | |
| Users count | |
| Status | |
| Actions | |

- **Actions:** Create organisation; view; activate/deactivate (with confirm dialog that explains the impact: users can't log in)
- **Empty state:** "No organisations yet"

**P2 Create organisation**
- **Fields:** legal name, display name, industry, country, plan tier, hosting region, first client admin (name + email)
- **On create:** an invite email goes to the client admin; the organisation stays `Onboarding` until they activate.

**P3 Organisation detail**
- Profile fields, status, created/updated dates
- Client admins list: add, remove, send/reset password link
- **Never shows** roles, candidates or artefacts. Add a visible note: "Hiring data is private to this organisation".

---

### C. Client Admin

**C1 Client dashboard**
- KPI tiles: active users, open roles, candidates in evaluation, decisions this month
- Recent jobs with status
- Pending invites
- Shortcuts: invite user, view jobs

**C2 User directory**
- **Columns:** name, email, role(s), status, last active, invited by
- **Actions:** search, filter by role/status, invite, edit, activate/deactivate, resend invite, send reset link

**C3 Invite / create user**
- Fields: name, email, role (one of five personas, or a custom role)
- Optional message
- Bulk invite *(later)*

**C4 Edit user**
- Name, role, status
- Deactivate confirmation, showing the impact (e.g. "Assigned to 3 open rating sheets")

**C5 Roles & permissions**
- List of roles (5 default system roles plus custom roles)
- Permission matrix editor (capabilities × role); system roles are read-only
- Create role, edit role, assign role to user
- ⚠ Scope to confirm: are custom roles in the MVP, or only assigning the fixed personas? Design the read-only matrix first. Add the editor if it's confirmed.

**C6 All jobs**
- **Columns:** role title, department, HM, recruiter, status, created, candidates, decision
- Opening a job shows a **status-only** detail: the progress tracker, with no artefact content (for Client Admin).

---

### H. Dashboards & roles list

**H1 Recruiter dashboard**
- **My roles:** cards or table with the role progress tracker (intake → artefacts approved → interviewing → decision)
- **Role progress dashboard:** per role, which artefact is waiting on whom ("Competency map awaiting Priya's approval")
- **Candidate progress summary:** candidates by status, and sheets overdue or still in draft
- **Actions:** New hiring request; chase interviewer *(proposed: sends a reminder email)*

**H2 Hiring Manager dashboard**
- **Needs your attention:** artefacts awaiting approval, your own draft rating sheets, decisions to record, rejected decisions to redo
- **My roles** with progress
- **Recently approved / activity**

**H3 Roles list**
- **Columns:** title, department, HM, recruiter, priority, criticality, status, candidates count, last activity
- **Filters:** status, department, priority
- Search
- Draft roles show a "Continue intake" action

---

### I. Client & Role Intake (scope area 2)

**I1 Intake wizard**
- Multi-step, with a left step list and "Save draft" on every step.
- Each section can be owned by the Recruiter or the HM. A section can be marked **"Request input from Hiring Manager"**, which sends an email *(proposed)*.

| Step | Fields | Owner |
|---|---|---|
| **1. Organisation context** *(captured once per organisation and reused; editable per role, proposed)* | Organisation profile (text), company website URL, industry, domain/sub-sector, business overview, approved company pages (URLs, multiple), uploaded documents (annual report, values handbook, strategy deck; PDF/DOCX) | Recruiter |
| **2. Hiring request** | Role title*, department/function*, hiring manager* (user picker), employment type* (full-time, contract, intern…), hiring priority* (high/medium/low), role criticality* (business-critical/important/standard), seniority/level*, number of openings, location / work mode | Recruiter |
| **3. Job description** | Upload JD (PDF/DOCX) **or** paste/enter manually **or** link. Review the parsed JD text (editable preview) | Recruiter |
| **4. Business context** | Team context, business objective (why hire now), business challenges, success expectations (12 months), hiring constraints (budget, timeline, location), additional notes | HM (Recruiter can draft) |
| **5. Structured role context** *(optional)* | Guided questions, e.g. "Who will they work with most?", "What must they never do?", "What does great look like in 90 days?" | HM |
| **6. Review & submit** | → I2 | |

- **Validation:** required fields marked; inline errors.
- **Upload states:** uploading, scanning, parsed, failed (unsupported, too large, password-protected).
- **Source list:** every URL and document becomes a **source** with an ID (S1, S2…), a type and a "User-provided" or "External" tag, plus a preview.
- **Disabled "Connect HRMS/Workday" tile** with a "Coming soon" label *(later)*.

**I2 Intake summary**
- Read-only summary of all sections, with "Edit" links
- Completeness indicator; warnings for missing optional context ("No business challenges added. AI output may be more generic.")
- **Submit for AI analysis** (Recruiter/HM)
- Explain what happens next: 4 artefacts will be drafted for review

**I3 AI generation in progress**
- **Steps:** reading sources → role intelligence → verifying claims → hiring strategy → competency map → interview kit → executive summaries
- Each step shows: running / done / failed
- Estimated time
- **User can leave the page.** The role shows `Generating…` in lists, and an email arrives when it's done *(proposed)*.
- **Partial failure:** completed artefacts are usable; the failed one shows "Retry".

---

### Shared pattern: AI artefact page
Use this pattern for R1, S1, F1, K1 and B1.

**Header bar:**
- artefact name and role name
- status badge and version (`AI draft · v1`, `Approved · v3`)
- last changed by and when
- **Actions, by permission:**
  - Edit (or Done editing)
  - Regenerate… (with optional instruction)
  - Reject… (reason required)
  - Approve
  - Reopen for edits (when approved)
  - Export PDF
  - Version history

**Body:**
1. **Executive summary card** at the top of every artefact. Shows the "last refinement instruction" if the artefact was regenerated with one.
2. Artefact content, with **inline editing** in edit mode.
3. **Manual notes / review notes** (HM): free-text notes attached to the artefact or a section.
4. **Version history drawer:** list of versions, each with an actor icon (AI vs human), action and comment; view any version; **compare two versions** *(proposed)*.

**States:**
- not generated
- generating
- failed (retry)
- draft
- edited
- approved (locked: all edit controls hidden, "Reopen for edits" creates a new draft version)
- rejected (reason banner, "Regenerate" or "Edit and resubmit")
- **downstream impact warning** when editing an artefact others depend on (e.g. "The interview kit was built on Competency map v2. Regenerate the kit?") *(proposed)*

**Regenerate drawer:** instruction text field with examples ("Make it shorter", "Emphasise the regulatory deadline"), scope (whole artefact or a section *(proposed)*), confirm.

**Reject modal:** reason (required), which feeds back to the AI and the audit trail.

---

### R1. Role Intelligence Brief (scope area 3)

| Section | Content |
|---|---|
| Executive summary | 3–5 sentences |
| Organisation understanding | Claims about the company, stage, strategy |
| Role purpose | Why the role exists now |
| Business problem served | What the hire must solve |
| Hiring risks | Cost of a wrong hire; profiles to avoid |
| Business insights | Context that shapes the hire |
| AI assumptions | Everything tagged *Assumed* or *Inferred*, collected |
| Information gaps | Questions the AI couldn't answer |
| Held back for review | Claims the verifier couldn't ground |

**Claim row:**
- type tag
- claim text
- source chips (S1, S2): hover or click opens a **source preview popover** with the source name, type, quoted snippet and a link to open the document or URL
- "Edited" flag
- in edit mode: inline text editing, delete claim, add manual claim (tagged User-provided)

**Top of page:**
- verifier stat ("94% of claims grounded")
- legend for the claim types

**Information gap card:** question text, answer field, Save. Answered gaps show the answer tagged User-provided. Dismiss *(proposed)*.

**Held-back claim card:** claim, confidence %, reason, and two actions: "Confirm & include" or "Discard".

**Source references panel** *(proposed)*: all sources (S1…Sn) with type, and the claims citing each.

**Personas:**
- HM: edit, approve, reject
- Recruiter: view, regenerate
- CHRO: view (approved only)

---

### S1. Hiring Strategy Blueprint (scope area 4)

**Executive summary**

**Hiring stages (interview loop):** an ordered list with drag to reorder (HM). Each stage has:

| Field | Notes |
|---|---|
| Name | |
| Assessment method | Interview, case presentation, take-home, panel, simulation, reference check, external assessment… |
| Format / duration | |
| Panel / interviewers | Roles or names |
| Competencies assessed | Chips; pick from the map |
| **Stage weight %** | |
| Why this stage | With sources |
| Evidence requirements | |

- **Actions:** add, remove or edit a stage; modify methods.
- **Stage-weight total meter:** must equal 100%; warn if it doesn't.

**Scoring rules panel:**
- **Qualification threshold:** overall weighted % (e.g. 70%)
- **Knockout criteria:** list of competencies with minimum scores. Editing links to the competency map, or is inline.
- **Weighted scoring logic:** an explanation of the formula in plain language, configurable where allowed (e.g. include or exclude the screening stage)
- **Preview weighted score impact:** a live table of current candidates (once they exist) showing score and outcome, updating as rules change. Before candidates exist, show an example candidate *(proposed)*.

**Evidence requirements** (role level): e.g. "Written evidence required for any rating of 4 or 5".

**Strategy risks:** AI-flagged risks in the process itself (e.g. "Loop too long for a competitive talent pool").

**Deliberately not recommended:** methods to avoid, with reasons.

**How the process changes by level:** campus / mid / leadership. The current level is highlighted.

**Manual recommendations:** an HM free-text section.

**Target loop duration** (e.g. "7 days end to end").

---

### F1. Competency Framework / Map (scope area 5)

**Executive summary**

**Weight distribution bar:** a stacked bar across all competencies, with a total meter (must be 100%).

**Competency table / cards**, grouped by **category** (Domain, Product craft, Technical, Leadership, Values…). Each competency has:

| Field | Notes |
|---|---|
| Name, description | |
| Category | |
| **Weight %** | Slider + number |
| **Knockout** | Off, or "minimum N" |
| Success indicators | List |
| Evidence indicators | What evidence demonstrates it |
| Red flags | List |
| Rating anchors | Per scale point: 1 / 3 / 5 by default |
| Why this weight | With sources |
| "AI proposed X%" | Shown when the HM changed the weight |

**Actions (HM):**
- add manual competency; remove; reorder
- edit any field
- modify categories
- **modify the rating scale** (number of points, labels, anchor text)
- add review notes
- approve / reject

**Locked when approved.** "Reopen for edits" creates a new version.

---

### K1. Interview & Assessment Kit, builder view (scope area 6)

**Executive summary**

**Interview flow / sequence:** stages in order, with stage weight. The HM can configure the sequence.

**Panel coverage matrix:** interviewers × competencies (● covered). Flag any competency nobody covers. Assign competency coverage per interviewer.

**Per stage / interviewer:**

| Element | Content |
|---|---|
| Focus areas | For this interviewer |
| Questions | Each mapped to competency chips |
| Follow-up probes | Per question |
| Evidence prompts | "Listen for…" |
| Green flags / red-flag prompts | |
| Rating rubric | Anchors per competency for this stage |
| **Threshold recommendation** | e.g. "Proceed if the round averages ≥3.0 and no red flag" |

**Actions (HM):**
- add or modify questions, follow-ups, rubrics, prompts
- add manual questions or notes
- change competency mapping
- approve / reject
- **Assign kit** to interviewers (links to N4)
- export PDF (a printable interviewer pack, one per interviewer)

**K2 Interview Kit, interviewer view**
- Read-only
- Only the interviewer's own stages, questions, probes, flags and rubric
- Printable

---

### N. Candidates & evaluation setup (scope area 7)

**N1 Candidates for role**

| Column | Content |
|---|---|
| Name | Plus current role/summary |
| Status | |
| Documents | Count |
| Assigned interviewers | Avatars, with sheet status per interviewer |
| Evaluation progress | e.g. 2/3 sheets submitted |
| External evidence | Count |
| Outcome | Once evaluated |

- **Actions:** add candidate, open record, withdraw/deactivate, filter by status
- **Empty state:** "No candidates yet. Add candidates manually. CV parsing isn't part of RoleLens V1."

**N2 Add / edit candidate (manual entry)**
- Full name*, email, phone, current role/company, years of experience, location, source *(proposed)*, notes
- Attach documents (CV, portfolio, etc.)
- Status
- Duplicate warning, matching on email *(proposed)*

**N3 Candidate record**
- **Header:** name, status (+ change status), role applied for
- **Tabs or sections:**
  - Profile
  - Documents (list, view/preview, attach)
  - Status history
  - Assignments (interviewers, linked kit version, sheet status)
  - External assessment evidence
  - Evaluation summary (→ N6)
- **Actions:** edit, withdraw, attach document, assign
- **Withdraw:** confirm dialog with an optional reason

**N4 Interviewer assignment**
- **Matrix:** rows are candidates, columns are interviewers (with their stages). A checkbox assigns; the cell shows sheet status.
- Assigning creates a rating sheet linked to the **current interview kit version** (shown: "Kit v2 · Approved"). Warn if the kit isn't approved yet.
- Can't unassign once a sheet is submitted.
- Also on the candidate record: "Map interviewers", "Link interview kit to evaluation", "Assign external assessment".
- **Email:** "You've been assigned to evaluate X" *(proposed)*

**N5 External assessment evidence**
- Fields: assessment name (e.g. "Take-home case"), provider *(proposed)*, result (score/text), date, attached document
- List with view and edit

**N6 Candidate evaluation summary** (Recruiter/HM/CHRO)
- Outcome badge with the reason
- Weighted score and coverage %
- Competency scores (with stage breakdown on hover)
- Supporting evidence: interviewer notes per competency
- Recommendations per interviewer, with confidence
- **AI evidence summary (advisory)** and automatic checks:
  - high rating with thin evidence
  - interviewers disagree (spread ≥ 2)
  - competency not assessed
  - weak score on a high-weight competency
  - red flags raised
  - recommendations split
  - draft sheets not counted
- **Export evaluation report (PDF)**

---

### E. Evidence capture / rating sheet (scope area 8)

**E1 My assignments** (interviewer home)
- Columns: candidate, role, my stage(s), interview date *(proposed)*, sheet status, action (Start / Continue / View)
- Sections: "To do" and "Submitted"
- **Empty state:** "Nothing assigned to you yet."

**E2 Evaluation form** (the interviewer's main screen; must be excellent on laptop **and usable on tablet and phone**)
- **Header:** candidate, role, my stage(s), sheet status, autosave indicator ("Draft saved 10:42")
- **Side panel or tab:** my interview kit (questions, probes, flags, rubric) and the candidate's documents. It stays visible while rating.
- **Per competency in my rounds:**
  - competency name with rubric anchors (shown on hover or expand)
  - **score** selector (1–5, or "Not assessed"), with anchor labels visible on the scale
  - **evidence notes** (what the candidate said or did). Required when the score is ≥4 *(proposed; matches the strategy's evidence requirement)*.
  - **behavioural observations**
  - responses to **evidence prompts / follow-up questions**
- "Other competencies" (outside my rounds) are collapsed; I can still rate them.
- **Overall section:**
  - **red flags** (multi-select from the framework's red flags, plus free text)
  - **positive signals**
  - **strengths**, **development areas**
  - **overall recommendation*** (Strong hire … Strong no hire)
  - **recommendation rationale***
  - **confidence level*** (Low / Medium / High)
  - comments
- **Actions:** Save draft (plus autosave); Review & submit
- **Independence:** never show other interviewers' scores.

**E3 Review before submit**
- Summary of all scores, notes and the recommendation
- Validation: missing required fields; high scores with no evidence
- "Edit" links back into the form
- **Submit & lock** with a confirm: "You won't be able to edit after submitting"

**E4 Submitted sheet (read-only)**
- Locked styling, with submitted time
- HM sees "Unlock for edits" (with reason) *(proposed)*

---

### D. Decision intelligence (scope area 9)

**D1 Decision dashboard** (per role)

1. **AI suggestion (advisory) banner:**
   - who ranks highest among candidates that meet the threshold
   - close calls (within 5 points)
   - incomplete candidates ("completing this could change the order")
   - knocked-out candidates, with reasons
   - always labelled advisory
2. **Banner if the competency map isn't approved:** "Scores are provisional".
3. **Comparison table** (one row per candidate):

   | Column | Content |
   |---|---|
   | Candidate | Name + summary |
   | Weighted score | Bar with a **threshold marker** line |
   | Coverage % | |
   | **Competency heatmap** | One cell per competency, with its weight in the column header. Knockout competencies outlined. Colour + number, never colour alone |
   | Threshold compliance | Outcome badge + reason |
   | Evidence completeness | Submitted / assigned sheets |
   | **Interviewer alignment** | Recommendation chips per interviewer, with confidence. Variance or conflict indicator |
   | Red flags | Count, opening the list |
   | Positive signals | Count *(proposed)* |
   | Role readiness | *(proposed: derived from gaps, e.g. "Ready with support")* |

4. **Compare view toggles:** competency comparison, overall ratings, interviewer recommendations, confidence levels.
5. **Insight panels** per selected candidate(s):
   - strengths summary, development areas, hiring risks
   - red-flag summary, positive signals
   - behavioural observations
   - evaluation variance, conflicting recommendations
   - evidence completeness
   - links to competency evidence
6. **Decision section** (→ D3 / D4)

**D2 Candidate comparison deep-dive**
- 2–3 candidates side by side
- Per competency: scores per interviewer and stage, and evidence quotes
- Recommendations and rationale

**D3 Capture final hiring decision** (HM)
- Select candidate (the dropdown shows each candidate's outcome)
- Decision type: Hire *(proposed: also "No hire / reopen search")*
- **Decision rationale*** (required)
- **Override warning:** choosing someone who is knocked out or below threshold is allowed but shows "This overrides the scoring rules" and is recorded.
- **Submit for CHRO approval** → status `Pending`; email to the CHRO *(proposed)*

**D4 Decision brief** (view / export PDF)
- Candidate, score, outcome, override flag
- HM rationale, submitted by and date
- Comparison snapshot
- Key evidence
- Approval status, with the CHRO comment
- Printable layout

**D5 CHRO approval** (inside D4 for the CHRO)
- Approve hire (comment optional) / Reject (comment required)
- On reject: the HM is notified and records a new decision; history keeps both

---

### B. 30/60/90-day Readiness Brief (scope area 10)
Uses the shared artefact pattern. It's generated when a decision is recorded.

**Banner while CHRO approval is pending:** "Don't share yet".

**Sections:**

| Section | Content |
|---|---|
| Executive summary | |
| Hiring decision summary | |
| Strongest evidence points | With quotes from interviewer notes |
| Watch-outs & capability gaps | Plus competencies not assessed |
| Development areas | |
| 30 / 60 / 90-day objectives | Three columns |
| Success milestones | |
| Manager coaching points | e.g. "move from anchor 3 towards anchor 5" |
| Coaching recommendations | |
| People to meet in week one | |

**Actions (HM):**
- generate, regenerate, edit, add manual recommendations
- approve / reject
- export PDF
- **B2 Share:** choose recipients (internal users; external email *(proposed)*), message, send. Share is logged.

---

### L. Leadership / CHRO

**L1 Hiring pipeline dashboard**
- **KPI tiles:** open roles, active candidates, evaluated, decisions awaiting my approval, time-to-decision *(proposed)*
- **Hiring metrics:** roles by status; candidates by stage; approval turnaround *(proposed)*
- "Awaiting your approval" list, opening D4/D5
- Roles table with status

**L2 Candidate review**
- Candidate list filtered by role
- Candidate full history: timeline of stages, interviewer feedback, HM feedback, decision
- Approve / reject (the D5 decision approval)
- View the decision brief, competency heatmap and readiness brief

---

### G. Governance & reporting (scope areas 11–12)

**G1 Governance** (per role, and organisation-wide for the CHRO)
- **AI-generated artefacts list:** type, version, status, generated and approved by
- **Approval history / rejection history:** with comments
- **Approval timeline:** visual timeline per role (created → generated → approvals → evaluations → decision)
- **Workflow progress:** artefact status tracker

**G2 Reports & export**

| Report | Content |
|---|---|
| Hiring summary | Role, artefact status, candidates, decision |
| Candidate evaluation | |
| Competency | |
| Decision | |
| Readiness | |
| Role intelligence / strategy / kit | Each artefact exportable |

- **Actions:** preview, export PDF (Excel *(later)*)
- **PDF template design needed:**
  - cover / header with organisation and role
  - "Generated by RoleLens on [date] by [user]"
  - confidentiality footer
  - page numbers
- Every export is logged.

**G3 Audit log**
- **Columns:** timestamp, actor (user or "AI"), action, object (role/artefact/candidate), details
- **Events:** created, generated, edited, approved, rejected, submitted, unlocked, exported, shared, decided, user and role changes
- Filters: date, actor, action, role
- Export *(proposed)*

---

### Q. Ask Rolie (scope area 13)
A contextual AI assistant inside the relevant screens.

**Entry point:** a persistent button (bottom-right or top bar) that opens a **side panel**. It doesn't navigate away.

**Context chip:** shows what Rolie is looking at, e.g. "Senior PM · Decision dashboard · v3" or "Candidate: Meera".

**Suggested questions** change by screen:

| Screen | Example questions |
|---|---|
| Role Intelligence | "Which claims are assumptions?" |
| Competency Map | "Explain the weights" |
| Interview Kit | "Give me a follow-up probe" |
| Rating sheet | "What should I probe with Meera?" |
| Dashboard | "Compare the candidates", "Why is Karthik knocked out?" |
| Any | "What should I do next?" |

**Panel layout:**
- conversation (question bubbles; answer bubbles with links to on-screen items or sources *(proposed)*)
- input field
- **capability notice:** "Rolie explains and suggests; it can't edit, approve or decide."

**Q2 Conversation history:** per role and user *(scope to confirm)*. List of past conversations; reopen.

**States:**
- thinking / streaming
- can't answer
- no access to that data (respects the persona's permissions)
- error

---

### X. System states
- **Global:** loading skeletons, empty states (with a next action), error (retry), 404, no access ("You don't have access to this. Ask your admin.").
- **Toasts:** success, error, info.
- **Confirmation dialogs:** destructive or irreversible actions (submit and lock, deactivate, withdraw, reject).
- **Unsaved changes guard.**
- **AI-specific states:**
  - generating (with steps)
  - partial failure
  - low-confidence warning
  - "content may be generic: add more context" nudge *(proposed)*

---

## 6. Key user journeys (prototype these end to end)

1. **Onboarding:**
   - Platform Admin creates the organisation, which invites the Client Admin.
   - Client Admin invites the Recruiter, HM, interviewers and CHRO.
   - Each user accepts their invite (A4).
2. **Role set-up:**
   - Recruiter starts a hiring request (I1, steps 1–3) and requests HM input.
   - HM completes business context (steps 4–5).
   - Submit (I2), then generation runs (I3).
3. **Artefact review:**
   - HM reviews Role Intelligence: answers gaps, resolves the held-back claim, edits a claim, approves.
   - HM reviews Strategy: adjusts stage weights and threshold, checks the preview, approves.
   - HM reviews the Competency map: adjusts weights and knockouts, approves.
   - HM reviews the Kit: checks coverage, approves.
4. **Candidate set-up:**
   - Recruiter adds candidates (N2), attaches CVs.
   - Recruiter assigns interviewers (N4), which emails them.
   - Recruiter adds external case results (N5).
5. **Evaluation:**
   - Interviewer opens My assignments (E1).
   - Fills the rating sheet with the kit side-by-side (E2), then reviews (E3).
   - Submits and the sheet locks (E4).
6. **Decision:**
   - HM opens the dashboard (D1): sees the knocked-out candidate, the incomplete one, the close call.
   - Compares candidates (D2).
   - Records the decision with rationale (D3).
   - CHRO approves (D5).
7. **Readiness:** HM reviews and approves the 90-day brief (B1), then shares it (B2).
8. **Governance:** CHRO views the approval timeline and audit (G1/G3); exports the decision report (G2).
9. **Rejection and re-work paths:**
   - artefact rejected → regenerate with instruction
   - CHRO rejects a decision → HM records a new one
   - HM unlocks a submitted sheet

---

## 7. Notifications (email) *(proposed; the SOW only implies invites and resets)*

| Trigger | Recipient |
|---|---|
| Invited to RoleLens | New user |
| Password reset | User |
| HM input requested on intake | HM |
| AI artefacts ready for review | Recruiter, HM |
| Artefact rejected | Recruiter |
| Assigned to evaluate a candidate | Interviewer |
| Rating sheet reminder (draft not submitted) | Interviewer |
| All sheets submitted for a candidate | HM, Recruiter |
| Decision awaiting approval | CHRO |
| Decision approved / rejected | HM, Recruiter |
| Readiness brief shared | Recipients |

Design one branded email template with variants.

---

## 8. Component inventory (for the design system)

**Shell & navigation**
- app shell, top bar, persona-based side nav
- role header with **artefact progress tracker**
- tabs with status dots, breadcrumbs

**Status & meta**
- status badges (all vocabularies in §2)
- version pill
- "last edited by" meta
- AI vs human actor icons
- lock indicator

**AI-specific**
- executive summary card
- **claim row** (type tag + text + source chips + edited flag)
- **source chip + source preview popover**
- information gap card
- held-back claim card
- verifier stat
- AI generation progress (steps)
- regenerate drawer
- reject modal
- version history drawer + compare view
- "AI suggestion · advisory" banner
- AI evidence-check list (warning / bad / info rows)
- Ask Rolie panel, chat bubbles, suggestion chips, context chip

**Configuration**
- weight slider + number input
- **total meter** (=100%)
- stacked weight bar
- knockout selector
- threshold input
- live score-impact preview table
- drag-to-reorder list
- rating-scale editor

**Evaluation & decision**
- score selector with anchor labels
- evidence textarea with "required" state
- red-flag multi-select
- recommendation selector / chip
- confidence selector / chip
- **heatmap cell**
- **score bar with threshold marker**
- interviewer alignment chips + variance indicator
- comparison table
- assignment matrix
- outcome badge with reason

**General**
- data tables (sort, filter, search, pagination, empty state)
- forms (text, textarea, select, user picker, date, multi-URL input)
- **file upload** (drag-drop, progress, scan, parsed preview, error)
- document viewer / preview
- KPI tiles
- simple charts (bar, stacked bar)
- timeline
- modals, drawers, toasts, tooltips
- skeletons
- empty and error states
- stepper (wizard)
- **PDF report templates**
- email template

---

## 9. Content & tone
- Plain, professional, confident. No hype words. Never anthropomorphise the AI beyond the Rolie persona.
- Always label AI output: "AI draft", "AI suggestion · advisory", "Generated from 6 sources".
- Explain rules in sentences: "Knocked out: Regulatory 2.0 is below the minimum of 3."
- Empty states always give the next step, and who can do it.
- Dates are absolute, e.g. "12 Oct 2026, 14:05".
- Use British/Indian English consistently: "organisation", "artefact".

---

## 10. Out of scope: don't design these for V1
- Candidate portal or any candidate-facing screen
- Sourcing, job posting, careers page
- CV parsing, ranking, auto-screening
- Interview scheduling, calendar integration *(later)*
- Video interviews, recording, transcription, AI interviewer
- Psychometric tests, coding tests, simulations engine
- ATS/HRMS integrations (just a "coming soon" placeholder)
- Onboarding workflows, LMS, performance tracking, quality-of-hire analytics
- Billing, payments, subscription management
- SSO (leave a button slot on login), Excel export, mobile apps

---

## 11. Design decisions to confirm (bring to the M1 workshop)
1. **Custom roles and permission editor:** in or out of V1? (C5)
2. **Organisation context:** captured once per organisation and reused, or per role?
3. **Intake ownership:** does the Recruiter or the HM own each section? Is "request HM input" a feature?
4. **Recommendation scale and confidence options;** is a "Hold" option needed?
5. **Interviewer visibility:** can interviewers see others' ratings after submitting?
6. **Is an HM unlock of submitted sheets allowed?** Is a reason required?
7. **Decision types beyond "Hire"** (e.g. no hire, reopen); can there be multiple openings or multiple hires per role?
8. **CHRO approval:** always required, or configurable per organisation or role?
9. **Readiness brief sharing:** internal users only, or external email (e.g. to the new hire)?
10. **Notifications:** email only, or an in-app bell as well?
11. **Ask Rolie:** history per user or per role; which screens; can it link to sources?
12. **Mobile priority:** rating sheet only, or wider?
13. **Rating-scale flexibility:** fixed 1–5, or configurable?
14. **Role lifecycle statuses** (on hold, cancelled, filled) and who can change them.
15. **Brand inputs** from the agency: logo, colours, type, illustration and icon style, and how closely the product follows the website.

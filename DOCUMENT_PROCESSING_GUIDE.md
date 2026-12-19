# DOCUMENT_PROCESSING_GUIDE.md — PDF upload, extraction, learning & quizzes

## Pipeline

```
Upload (POST /api/documents/upload, pending)
  → Process (POST /api/documents/:id/process)
      1. Text extraction (pdf / docx / image-OCR)
      2. Page markers [[PAGE n]] retained in extractedText (PDF)
      3. Chunking (page-aware) → pageCount / chunkCount stored
      4. AI analysis (separate step): summary, mainSubject, topics,
         chapters, concepts, keyPoints, learningObjectives,
         difficultyAssessment — sampled excerpts across the whole
         document, never just the opening/copyright pages
  → Ready / Extracted (see Readiness below)
  → Learn from my PDF (POST /api/documents/:id/ask)
  → Generate a quiz (POST /api/documents/:id/generate-quiz)
```

Supported uploads: PDF, DOCX, JPEG/PNG/WebP images (OCR), max 10 MB
(`MAX_FILE_SIZE`). Ownership is enforced on every document endpoint —
documents are never served statically and other users' documents are
invisible (404).

## Readiness (no more misleading “completed”)

Stored fields keep the existing `processingStatus`
(`pending|processing|completed|failed`) plus `analysisStatus`
(`not_started|pending|completed|unavailable`) for compatibility. The API
also returns a derived **`readiness`**:

| readiness | Meaning | UI badge |
| --- | --- | --- |
| `pending` | Uploaded, not processed yet | Pending |
| `processing` | Extraction/analysis running | Processing |
| `extracted` | Text extracted, AI analysis unavailable | amber “Text extracted — analysis unavailable” + **Retry analysis** button |
| `ready` | Extraction **and** analysis completed | green “Ready” |
| `failed` | Extraction failed (e.g. scanned PDF, too little text) | red + reason |

“Learn from my PDF” and document quizzes work in the `extracted` state
(they need the text, not the summary); only the document *information*
(summary/topics/chapters) needs `ready`. Re-processing (`POST /process`,
sync by default; `{ "async": true }` → `202` + background job for large
files) re-runs extraction + analysis, so retrying after fixing the AI
provider fills in the summary.

## PDF extraction details

- Uses `pdf-parse` with a per-page renderer; pages are joined with
  `[[PAGE n]]` markers, so chunking/retrieval can cite **real** page
  numbers. Verified live on the uploaded books in `backend/uploads/`
  (142-page and 123-page PDFs: marker count == page count).
- If per-page rendering captures <50% of the plain extraction, the plain
  text is used (unpaged; source pages then legitimately stay null).
- Empty/thin extraction (<50 readable chars) ⇒ `failed` with an explicit
  reason. A scanned PDF with no text layer fails with guidance to upload
  a text-based PDF or page images (images *are* OCR-processed via
  Tesseract). Multi-page PDF-to-image OCR is not bundled (no renderer
  dependency), so this limitation is surfaced honestly instead of
  pretending extraction succeeded.

## Retrieval (“Learn from my PDF”)

No embedding provider is configured in this project, so retrieval is the
reliable text-search fallback described in the task:

1. Document is split into page-aware chunks (`buildChunks`, ~3–6k chars).
2. Chunks are scored by query-term frequency (stopwords removed).
3. Top chunks are sent to the LLM with a grounded prompt: answer only
   from the chunks, say plainly when the document doesn't cover something,
   never invent page numbers/citations.
4. The API returns `sources: [{chunkIndex, pageStart, pageEnd}]` for the
   chunks actually used; the UI renders “Source: page N” chips under the
   answer. Unpaged documents return no page sources (never fabricated).

To upgrade to embeddings later: replace the scoring step in
`retrieveRelevantChunksWithSources` — the chunk/source contract stays.

## Document quizzes

- Options: difficulty easy/medium/hard/mixed, 5/10/15/20 questions in the
  UI (API allows 1–50), scope = whole document / chapter / section /
  focus topics, type = mixed/MCQ/true-false/fill-blank (API also
  written/numerical/programming).
- Questions are generated **only** from retrieved chunks of that document
  (`generateQuizFromDocument`), validated in `parseQuizResponse`:
  near-duplicates against recent history rejected, and questions sharing
  no meaningful term with the source content rejected as unsupported.
- Every stored question carries server-assigned `sourceChunkIndex` /
  `sourcePage` (best token-overlap chunk; null if none — never invented).
- If the retrieved content is too short for the requested count, the API
  returns `422 INSUFFICIENT_DOCUMENT_TEXT` suggesting a smaller quiz.
- On AI/provider failure there is **no generic fallback**: the endpoint
  fails with the mapped provider error (e.g. 429 + Retry-After) and
  creates no quiz. Fabricated “document” questions are never returned.
- Previous questions for the same user+document are recorded in
  `QuestionHistory` and excluded next time (see QUIZ_GENERATION_GUIDE.md).

## Copyright-aware behaviour

Uploaded documents are processed privately for the owner's learning:
answers summarise/explain in the model's own words, quizzes assess
concepts rather than copying passages, prompts forbid long verbatim
reproduction, and document analysis explicitly ignores
publication/copyright boilerplate. Access is owner-only.

## Per-document performance

Document attempts copy `documentId` onto the attempt at submission.
`GET /api/performance/documents` and `GET /api/performance/documents/:documentId`
return per-document totals, correct/incorrect, average/best score,
per-difficulty breakdown, per-topic accuracy and the score series —
completely separate from normal quiz performance
(`sourceTypePerformance` on the overview). The Documents workspace shows
the same card for the open document.

const fs = require('fs');
const path = require('path');
const pdf = require('pdf-parse');
const mammoth = require('mammoth');
const { Tesseract } = require('tesseract.js');

// --- pdf.js log-flood guard -------------------------------------------------
// pdf-parse bundles an old pdf.js (v1.10.x). For PDFs whose embedded fonts
// use custom (symbolic) encodings without a usable ToUnicode map, pdf.js
// maps glyphs into the Unicode Private Use Area and prints
//   "Warning: Ran out of space in font private use area."
// once PER affected glyph — a single 100+ page upload can flood the server
// log with thousands of identical lines (observed: 4,033 for one PDF).
// The warning is non-fatal: extraction still succeeds and the extracted
// text is unchanged whether or not the warning prints. There is no
// supported verbosity switch exposed through pdf-parse 1.x (its bundled
// pdf.js exports no setVerbosityLevel, and setting the main-thread
// `verbosity` property does not reach the fake worker), so during PDF
// extraction ONLY we intercept console output, count that exact repeated
// warning, suppress it, and emit one summary line when the extraction
// window closes. Reference-counted so concurrent extractions share one
// patch and the real console is always restored (finally).
const PDFJS_PUA_WARNING = 'Ran out of space in font private use area.';
const pdfWarningGuard = {
  active: 0,
  suppressed: 0,
  originalLog: null,
  originalWarn: null,
};

function isPdfjsPuaWarning(args) {
  return args.length > 0 && String(args[0]).includes(PDFJS_PUA_WARNING);
}

function beginPdfWarningSuppression() {
  if (pdfWarningGuard.active === 0) {
    pdfWarningGuard.suppressed = 0;
    pdfWarningGuard.originalLog = console.log;
    pdfWarningGuard.originalWarn = console.warn;
    const originalLog = pdfWarningGuard.originalLog;
    const originalWarn = pdfWarningGuard.originalWarn;
    console.log = (...args) => {
      if (isPdfjsPuaWarning(args)) {
        pdfWarningGuard.suppressed += 1;
        return;
      }
      return originalLog(...args);
    };
    console.warn = (...args) => {
      if (isPdfjsPuaWarning(args)) {
        pdfWarningGuard.suppressed += 1;
        return;
      }
      return originalWarn(...args);
    };
  }
  pdfWarningGuard.active += 1;
}

function endPdfWarningSuppression() {
  pdfWarningGuard.active = Math.max(0, pdfWarningGuard.active - 1);
  if (pdfWarningGuard.active > 0) return;
  const { originalLog, originalWarn, suppressed } = pdfWarningGuard;
  console.log = originalLog;
  console.warn = originalWarn;
  pdfWarningGuard.originalLog = null;
  pdfWarningGuard.originalWarn = null;
  pdfWarningGuard.suppressed = 0;
  if (suppressed > 0) {
    originalWarn(
      `PDF extraction: suppressed ${suppressed} repeated pdf.js font warning(s) ` +
        `("${PDFJS_PUA_WARNING}"). This is harmless — the PDF's fonts overflow ` +
        `pdf.js's private-use glyph mapping; text extraction still completed.`
    );
  }
}

class DocumentService {
  /**
   * Extract text from PDF file
   */
  async extractPDFText(filePath) {
    beginPdfWarningSuppression();
    try {
      const dataBuffer = fs.readFileSync(filePath);
      // Per-page rendering so every extracted page keeps its page number:
      // pages are joined with [[PAGE n]] markers that chunking/retrieval
      // uses for source references. pdf-parse renders pages in order;
      // the counter is incremented once per rendered page. If per-page
      // rendering yields nothing usable we fall back to the plain
      // whole-document extraction (still valid text, just unpaged).
      let pageCounter = 0;
      const pagedText = [];
      const renderPage = (pageData) => {
        pageCounter += 1;
        const thisPage = pageCounter;
        return pageData.getTextContent().then((textContent) => {
          let lastY;
          let text = '';
          for (const item of textContent.items) {
            if (lastY === item.transform[5] || !lastY) {
              text += item.str;
            } else {
              text += `\n${item.str}`;
            }
            if (item.str.endsWith(' ')) text = text.slice(0, -1);
            lastY = item.transform[5];
          }
          pagedText[thisPage - 1] = text;
          return text;
        });
      };
      const data = await pdf(dataBuffer, { pagerender: renderPage });
      const pageCount = data.numpages || pagedText.length || 0;
      const joinedPaged = pagedText
        .map((pageText, i) => `[[PAGE ${i + 1}]]\n${pageText || ''}`)
        .join('\n');
      const plainText = data.text || '';
      // Prefer paged text only when it actually captured the pages;
      // otherwise the plain extraction is authoritative.
      const usePaged = joinedPaged.replace(/\[\[PAGE \d+\]\]/g, '').trim().length >= Math.floor(plainText.trim().length * 0.5);
      const text = usePaged ? joinedPaged : plainText;
      return {
        text,
        textLength: text ? text.length : 0,
        pages: pageCount,
      };
    } catch (error) {
      throw new Error(`PDF extraction failed: ${error.message}`);
    } finally {
      endPdfWarningSuppression();
    }
  }

  /**
   * Extract text from DOCX file
   */
  async extractDOCXText(filePath) {
    try {
      const result = await mammoth.extractRawText({ path: filePath });
      return {
        text: result.value || '',
        textLength: result.value ? result.value.length : 0,
      };
    } catch (error) {
      throw new Error(`DOCX extraction failed: ${error.message}`);
    }
  }

  /**
   * Extract text from image using OCR
   */
  async extractImageText(filePath) {
    try {
      const result = await Tesseract.recognize(filePath, 'eng');
      const text = result.data.text || '';

      return {
        text,
        textLength: text.length,
      };
    } catch (error) {
      throw new Error(`OCR extraction failed: ${error.message}`);
    }
  }

  /**
   * Extract text based on file type
   */
  async extractText(filePath, fileType) {
    switch (fileType) {
      case 'pdf':
        return this.extractPDFText(filePath);
      case 'docx':
        return this.extractDOCXText(filePath);
      case 'image':
        return this.extractImageText(filePath);
      default:
        throw new Error(`Unsupported file type: ${fileType}`);
    }
  }

  /**
   * Process document: extract text, generate summary, extract topics
   */
  async processDocument(document, aiService, language = 'en') {
    const filePath = document.storagePath;

    if (!fs.existsSync(filePath)) {
      throw new Error('Document file not found on server');
    }

    // Extract text
    const extraction = await this.extractText(filePath, document.fileType);

    const cleanExtracted = String(extraction.text || '').replace(/\[\[PAGE \d+\]\]\n?/g, '');
    if (!extraction.text || cleanExtracted.trim().length < 50) {
      const scannedHint =
        document.fileType === 'pdf'
          ? ' This looks like a scanned PDF with no embedded text layer: upload a text-based PDF, or upload individual pages as images (image uploads are OCR-processed).'
          : '';
      return {
        extractedText: extraction.text || '',
        textLength: extraction.text ? extraction.text.length : 0,
        pageCount: extraction.pages || 0,
        chunkCount: 0,
        processingStatus: 'failed',
        processingError: `Insufficient readable text found in the document. Please upload a document with more content.${scannedHint}`,
        topics: [],
        summary: '',
        concepts: [],
      };
    }

    // Generate AI analysis (summary, main subject, topics, chapters,
    // concepts, key points). Kept separate from raw text extraction: if the
    // AI is unavailable we store the extracted text with analysisStatus
    // "unavailable" and an EMPTY summary — never a fake description made
    // from the first few extracted characters (often copyright boilerplate).
    let aiResult = null;
    let analysisStatus = 'unavailable';
    try {
      aiResult = await aiService.generateDocumentSummary({
        extractedText: extraction.text,
        filename: document.originalName,
        language,
      });
      analysisStatus = 'completed';
    } catch (aiError) {
      console.warn('AI document analysis unavailable:', aiError.message);
    }

    const toStringList = (value, max) =>
      (Array.isArray(value) ? value : [])
        .map((item) => String(item || '').trim())
        .filter(Boolean)
        .slice(0, max);

    return {
      extractedText: extraction.text,
      textLength: extraction.text.length,
      pageCount: extraction.pages || 0,
      chunkCount: this.buildChunks(extraction.text, 3000).length,
      processingStatus: 'completed',
      processingError: '',
      analysisStatus,
      summary: aiResult && typeof aiResult.summary === 'string' ? aiResult.summary.trim() : '',
      mainSubject: aiResult && typeof aiResult.mainSubject === 'string' ? aiResult.mainSubject.trim().slice(0, 160) : '',
      topics: aiResult ? toStringList(aiResult.topics, 20) : [],
      chapters: aiResult ? toStringList(aiResult.chapters, 30) : [],
      concepts: aiResult ? toStringList(aiResult.concepts, 25) : [],
      keyPoints: aiResult ? toStringList(aiResult.keyPoints, 15) : [],
      learningObjectives: aiResult ? toStringList(aiResult.learningObjectives, 12) : [],
      difficultyAssessment: aiResult && typeof aiResult.difficultyAssessment === 'string' ? aiResult.difficultyAssessment.trim().toLowerCase().slice(0, 20) : '',
    };
  }

  /**
   * Generate quiz from document content
   */
  async generateQuizFromDocument(document, options, aiService) {
    const {
      subject,
      difficulty,
      numberOfQuestions = 10,
      topics,
      additionalInstructions,
      questionTypePreference,
      language = 'en',
      avoidQuestions = [],
      chapter = '',
      section = '',
    } = options;

    if (!document.extractedText || document.extractedText.length < 100) {
      throw new Error('Document does not have sufficient content for quiz generation');
    }

    const docNameTopic = document.originalName.replace(/\.[^/.]+$/, ''); // Remove extension
    const requestedTopics = (Array.isArray(topics) ? topics : [])
      .map((t) => String(t).trim())
      .filter(Boolean);
    const chapterText = String(chapter || '').trim().slice(0, 160);
    const sectionText = String(section || '').trim().slice(0, 160);
    const scopeTopics = [chapterText, sectionText].filter(Boolean);
    const effectiveTopics =
      requestedTopics.length > 0
        ? requestedTopics
        : scopeTopics.length > 0
          ? scopeTopics
          : [docNameTopic];

    // For large documents, retrieve the chunks most relevant to the
    // requested topics/chapter/section instead of silently using only the
    // opening pages; falls back to the opening chunks when nothing matches.
    const retrieved = this.retrieveRelevantChunksWithSources(
      document.extractedText,
      [...effectiveTopics, chapterText, sectionText, docNameTopic].filter(Boolean).join(' '),
      { chunkSize: 6000, maxChunks: 2, maxChars: 12000 }
    );
    const sourceContent = retrieved.content;

    // Honest size check: a very short document cannot support a long quiz
    // without inventing or repeating questions. Fail with an actionable
    // message (the controller maps this to 422) instead of padding.
    const requested = Number(numberOfQuestions) || 10;
    if (sourceContent.length < Math.max(100, requested * 60)) {
      const err = new Error(
        'This document does not contain enough readable content for that many questions. Try a smaller quiz (for example 5 questions) or a different section.'
      );
      err.statusCode = 422;
      err.code = 'INSUFFICIENT_DOCUMENT_TEXT';
      throw err;
    }

    const scopeInstructions = [
      String(additionalInstructions || '').trim(),
      chapterText ? `Focus on the chapter: ${chapterText}` : '',
      sectionText ? `Focus on the section: ${sectionText}` : '',
      'Every question must be answerable from the supplied document content. Do not invent facts outside it.',
    ]
      .filter(Boolean)
      .join('\n')
      .slice(0, 1000);

    const quizResult = await aiService.generateQuiz({
      subject,
      topics: effectiveTopics,
      difficulty,
      numberOfQuestions,
      sourceContent,
      additionalInstructions: scopeInstructions,
      topicDescription: scopeTopics.join(' - ').slice(0, 500),
      avoidQuestions,
      questionTypePreference,
      language,
    });

    // Attach the supporting chunk/page to every question (server-side
    // token overlap against the chunks actually sent to the model).
    // Questions with no supporting chunk keep null provenance — they were
    // still validated against the source content in parseQuizResponse,
    // but we never invent a page reference for them.
    const allChunks = this.buildChunks(document.extractedText, 6000);
    const questions = (quizResult.questions || []).map((q) => {
      const support = this.findSupportingChunk(q, retrieved.chunks.length ? retrieved.chunks : allChunks);
      return {
        ...q,
        sourceChunkIndex: support ? support.index : null,
        sourcePage: support && support.pageStart != null ? support.pageStart : null,
      };
    });

    return { ...quizResult, questions };
  }

  /**
   * Retrieve the document chunks most relevant to a query, so large
   * documents are searched rather than silently truncated to their
   * opening pages. Small documents are returned whole. When no chunk
   * matches the query terms, the opening chunks are used (previous
   * behaviour for summaries/quiz generation).
   */
  retrieveRelevantChunks(text, query, opts = {}) {
    return this.retrieveRelevantChunksWithSources(text, query, opts).content;
  }

  /**
   * Build page-aware chunks from extracted text. PDF extraction inserts
   * [[PAGE n]] markers; each chunk records the page(s) it came from so
   * answers and quiz questions can cite real source pages (never invented
   * ones — unpaged text simply yields null pages). Chunks never span a
   * page break unless a single page is larger than chunkSize.
   */
  buildChunks(text, chunkSize = 3000) {
    const raw = String(text || '');
    if (!raw.trim()) return [];
    const pageRe = /\[\[PAGE (\d+)\]\]\n?/g;
    const segments = [];
    let lastPage = null;
    let lastIndex = 0;
    let match;
    const hasMarkers = raw.includes('[[PAGE ');
    if (hasMarkers) {
      while ((match = pageRe.exec(raw)) !== null) {
        if (match.index > lastIndex) {
          segments.push({ page: lastPage, text: raw.slice(lastIndex, match.index) });
        }
        lastPage = Number(match[1]);
        lastIndex = match.index + match[0].length;
      }
      segments.push({ page: lastPage, text: raw.slice(lastIndex) });
    } else {
      segments.push({ page: null, text: raw });
    }

    const chunks = [];
    for (const segment of segments) {
      const segText = segment.text.trim();
      if (!segText) continue;
      // Boundary-aware slicing: prefer sentence ends near the window edge.
      let start = 0;
      while (start < segText.length) {
        let end = Math.min(segText.length, start + chunkSize);
        if (end < segText.length) {
          const window = segText.slice(start, end);
          const breakAt = Math.max(
            window.lastIndexOf('. '),
            window.lastIndexOf('? '),
            window.lastIndexOf('! '),
            window.lastIndexOf('\n')
          );
          if (breakAt > chunkSize * 0.4) end = start + breakAt + 1;
        }
        const piece = segText.slice(start, end).trim();
        if (piece) {
          chunks.push({
            index: chunks.length,
            text: piece,
            pageStart: segment.page,
            pageEnd: segment.page,
          });
        }
        start = end;
        while (start < segText.length && /\s/.test(segText[start])) start += 1;
      }
    }
    return chunks;
  }

  /**
   * Text-search retrieval (the reliable fallback when no embedding
   * provider is configured): score chunks by query-term frequency and
   * return the most relevant ones in document order WITH their source
   * references. Small documents are returned whole.
   */
  retrieveRelevantChunksWithSources(text, query, { chunkSize = 3000, maxChunks = 4, maxChars = 12000 } = {}) {
    if (!text) return { content: '', sources: [], chunks: [] };
    const cleanText = String(text).replace(/\[\[PAGE \d+\]\]\n?/g, '');
    if (text.length <= maxChars) {
      const chunks = this.buildChunks(text, chunkSize);
      return {
        content: cleanText.slice(0, maxChars),
        sources: chunks.map((c) => ({ chunkIndex: c.index, pageStart: c.pageStart, pageEnd: c.pageEnd, score: 1 })),
        chunks,
      };
    }

    const chunks = this.buildChunks(text, chunkSize);
    if (chunks.length <= maxChunks) {
      return {
        content: chunks.map((c) => c.text).join('\n\n').slice(0, maxChars),
        sources: chunks.map((c) => ({ chunkIndex: c.index, pageStart: c.pageStart, pageEnd: c.pageEnd, score: 1 })),
        chunks,
      };
    }

    const stopwords = new Set([
      'the', 'and', 'for', 'with', 'this', 'that', 'from', 'what', 'how',
      'does', 'about', 'please', 'explain', 'document', 'into', 'are',
      'you', 'can', 'its', 'have', 'has', 'been', 'were', 'was',
    ]);
    const terms = [...new Set(
      String(query || '')
        .toLowerCase()
        .match(/[\p{L}\p{N}]{2,}/gu) || []
    )].filter((t) => !stopwords.has(t));

    const opening = () => {
      const picked = chunks.slice(0, maxChunks);
      return {
        content: picked.map((c) => c.text).join('\n\n').slice(0, maxChars),
        sources: picked.map((c) => ({ chunkIndex: c.index, pageStart: c.pageStart, pageEnd: c.pageEnd, score: 0 })),
        chunks: picked,
      };
    };
    if (terms.length === 0) return opening();

    const scored = chunks
      .map((chunk) => {
        const haystack = chunk.text.toLowerCase();
        let score = 0;
        for (const term of terms) {
          score += haystack.split(term).length - 1;
        }
        return { ...chunk, score };
      })
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, maxChunks)
      .sort((a, b) => a.index - b.index); // restore document order

    if (scored.length === 0) return opening();
    return {
      content: scored.map((c) => c.text).join('\n\n').slice(0, maxChars),
      sources: scored.map((c) => ({ chunkIndex: c.index, pageStart: c.pageStart, pageEnd: c.pageEnd, score: c.score })),
      chunks: scored,
    };
  }

  /**
   * Best supporting chunk for a generated question (by shared content
   * tokens with question + answer + explanation). Returns null when no
   * chunk shares a meaningful term — such a question is unsupported and
   * must not be presented as document-grounded.
   */
  findSupportingChunk(questionLike, chunks) {
    const { contentTokenSet } = require('../utils/questionSimilarity');
    const combined = `${questionLike.question || ''} ${questionLike.correctAnswer || ''} ${questionLike.explanation || ''}`;
    const qTokens = contentTokenSet(combined);
    if (qTokens.size === 0 || !chunks || chunks.length === 0) return null;
    let best = null;
    let bestScore = 0;
    for (const chunk of chunks) {
      const text = typeof chunk === 'string' ? chunk : chunk.text;
      const chunkTokens = contentTokenSet(text);
      let score = 0;
      for (const token of qTokens) if (chunkTokens.has(token)) score += 1;
      if (score > bestScore) {
        bestScore = score;
        best = chunk;
      }
    }
    return bestScore > 0 ? best : null;
  }

  /**
   * Answer a learner's custom prompt strictly from the uploaded
   * document: retrieve the relevant chunks for the prompt, then ask
   * the AI with a grounded prompt (it must say when the document does
   * not cover something). Throws on empty/invalid AI output — the
   * caller surfaces a clear error instead of fake content.
   */
  async askDocument(document, { prompt, history = [], language = 'en' }, aiService) {
    if (!document.extractedText || document.extractedText.length < 100) {
      const err = new Error('Document does not have sufficient readable content to answer questions about it');
      err.statusCode = 400;
      throw err;
    }

    const retrieved = this.retrieveRelevantChunksWithSources(document.extractedText, prompt);
    const documentContent = retrieved.content;

    const answer = await aiService.answerDocumentQuestion({
      question: prompt,
      documentName: document.originalName,
      documentContent,
      history,
      language,
    });

    if (typeof answer !== 'string' || !answer.trim()) {
      const err = new Error('AI service returned an invalid response');
      err.aiCategory = 'invalid_response';
      throw err;
    }

    // Source references come only from the chunks actually retrieved
    // (real page numbers from the PDF markers; null pages for unpaged
    // text). Never invented.
    const sources = retrieved.sources
      .filter((s) => s.pageStart !== null && s.pageStart !== undefined)
      .map((s) => ({ chunkIndex: s.chunkIndex, pageStart: s.pageStart, pageEnd: s.pageEnd }));

    return { answer: answer.trim(), language, sources };
  }

  /**
   * Chunk text into smaller pieces for processing large documents.
   * Page markers are stripped from the returned strings (use
   * buildChunks when page references are needed).
   */
  chunkText(text, maxChunkSize) {
    const chunks = this.buildChunks(text, maxChunkSize || 3000);
    return chunks.length > 0 ? chunks.map((c) => c.text) : [String(text || '')];
  }
}

module.exports = new DocumentService();

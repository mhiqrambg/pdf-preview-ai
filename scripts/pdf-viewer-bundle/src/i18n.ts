export type LanguagePreference = "system" | "en" | "id";
export type Language = "en" | "id";

const strings = {
  "empty.title": { en: "Open a PDF", id: "Buka PDF" },
  "empty.body": {
    en: "Choose a file or drop it anywhere in this window.",
    id: "Pilih file atau lepaskan di jendela ini.",
  },
  "empty.choose": { en: "Choose file", id: "Pilih file" },
  "sidebar.resize": { en: "Resize sidebar", id: "Ubah ukuran sidebar" },
  "sidebar.label": { en: "AI assistant", id: "Asisten AI" },
  "sidebar.panel": { en: "Reading sidebar", id: "Sidebar baca" },
  "sidebar.tabs": { en: "Sidebar views", id: "Tampilan sidebar" },
  "sidebar.assistantTab": { en: "AI Chat", id: "Chat AI" },
  "notes.tab": { en: "Notes", id: "Catatan" },
  "notes.new": { en: "Add note", id: "Tambah catatan" },
  "notes.newAria": {
    en: "Add a note from the current page",
    id: "Tambah catatan dari halaman saat ini",
  },
  "notes.list": { en: "Saved notes", id: "Catatan tersimpan" },
  "notes.empty": {
    en: "No notes yet. Add one from the page you are reading.",
    id: "Belum ada catatan. Tambahkan dari halaman yang sedang dibaca.",
  },
  "notes.bodyLabel": { en: "Note body", id: "Isi catatan" },
  "notes.bodyPlaceholder": { en: "Write a note…", id: "Tulis catatan…" },
  "notes.page": { en: "Page {page}", id: "Halaman {page}" },
  "notes.goToPage": { en: "Go to page {page}", id: "Buka halaman {page}" },
  "notes.untitled": { en: "Empty note", id: "Catatan kosong" },
  "notes.checklistItem": { en: "Checklist item", id: "Item daftar periksa" },
  "notes.bold": { en: "Bold", id: "Tebal" },
  "notes.italic": { en: "Italic", id: "Miring" },
  "notes.bullets": { en: "Bullet list", id: "Daftar butir" },
  "notes.checklist": { en: "Checklist", id: "Daftar periksa" },
  "notes.delete": { en: "Delete note", id: "Hapus catatan" },
  "notes.deleteConfirm": {
    en: "Delete this note? This cannot be undone.",
    id: "Hapus catatan ini? Tindakan ini tidak bisa dibatalkan.",
  },
  "notes.deleteAction": { en: "Delete", id: "Hapus" },
  "notes.retry": { en: "Retry", id: "Coba lagi" },
  "notes.saved": { en: "Saved", id: "Tersimpan" },
  "notes.saveFailed": {
    en: "The note could not be saved. Local storage may be full.",
    id: "Catatan tidak dapat disimpan. Penyimpanan lokal mungkin penuh.",
  },
  "notes.readFailed": {
    en: "Notes could not be loaded. Your draft is still open.",
    id: "Catatan tidak dapat dimuat. Drafmu tetap terbuka.",
  },
  "notes.deleteFailed": {
    en: "The note could not be deleted.",
    id: "Catatan tidak dapat dihapus.",
  },
  "notes.formatFailed": {
    en: "That formatting could not be applied. Put the cursor in the note and try again.",
    id: "Format itu tidak dapat diterapkan. Letakkan kursor di catatan lalu coba lagi.",
  },
  "notes.unsavedBadge": { en: "Not saved", id: "Belum tersimpan" },
  "notes.unsavedOne": {
    en: "1 note is not saved. Its draft is kept.",
    id: "1 catatan belum tersimpan. Drafnya tetap disimpan.",
  },
  "notes.unsavedMany": {
    en: "{count} notes are not saved. Their drafts are kept.",
    id: "{count} catatan belum tersimpan. Drafnya tetap disimpan.",
  },
  "sidebar.subtitle": { en: "Ask about this PDF", id: "Tanya tentang PDF ini" },
  "sidebar.closeAria": { en: "Close sidebar", id: "Tutup sidebar" },
  "chat.newChat": { en: "New chat", id: "Chat baru" },
  "chat.revert": { en: "Revert", id: "Revert" },
  "chat.revertTitle": { en: "Revert from this question?", id: "Revert dari pertanyaan ini?" },
  "chat.revertDescription": {
    en: "This question, its answer, and all later messages will be removed from this chat and future AI context. Other chats will not change. This cannot be undone.",
    id: "Pertanyaan ini, jawabannya, dan semua pesan setelahnya akan dihapus dari chat ini dan konteks AI berikutnya. Chat lain tidak berubah. Tindakan ini tidak bisa dibatalkan.",
  },
  "chat.revertConfirm": { en: "Revert messages", id: "Revert pesan" },
  "chat.revertFailed": {
    en: "Messages could not be reverted. History may have changed or storage is unavailable. Reopen this chat and try again.",
    id: "Pesan tidak bisa direvert. Riwayat mungkin berubah atau penyimpanan tidak tersedia. Buka ulang chat ini lalu coba lagi.",
  },
  "chat.sessions": { en: "Chat sessions", id: "Sesi chat" },
  "chat.history": { en: "History", id: "Riwayat" },
  "chat.active": { en: "Active", id: "Aktif" },
  "chat.noSessions": {
    en: "No saved chats for this document.",
    id: "Belum ada chat tersimpan untuk dokumen ini.",
  },
  "chat.busy": {
    en: "Wait for the current answer to finish.",
    id: "Tunggu jawaban saat ini selesai.",
  },
  "chat.deleteSession": {
    en: "Delete chat {title}",
    id: "Hapus chat {title}",
  },
  "sidebar.emptyTitle": { en: "Ask about the document", id: "Tanya tentang dokumen" },
  "sidebar.emptyBody": {
    en: "Select text for a focused question, or ask anything below.",
    id: "Pilih teks untuk pertanyaan spesifik, atau tanya apa saja di bawah.",
  },
  "chat.retry": { en: "Retry", id: "Coba lagi" },
  "chat.attachmentAria": { en: "Selected text", id: "Teks terpilih" },
  "chat.removeAria": { en: "Remove attachment", id: "Hapus lampiran" },
  "chat.composerLabel": { en: "Question", id: "Pertanyaan" },
  "chat.placeholder": { en: "Ask about this PDF…", id: "Tanya tentang PDF ini…" },
  "chat.hint": {
    en: "Return to send · Shift-Return for a new line",
    id: "Return untuk kirim · Shift-Return untuk baris baru",
  },
  "chat.stop": { en: "Stop", id: "Hentikan" },
  "chat.attach": { en: "Attach", id: "Lampirkan" },
  "chat.currentPdf": { en: "Current PDF", id: "PDF saat ini" },
  "chat.otherOpenPdfs": { en: "Other open PDFs", id: "PDF lain yang terbuka" },
  "chat.openPdf": { en: "Open PDF", id: "PDF terbuka" },
  "chat.selectFromScreen": { en: "Select from screen", id: "Pilih dari layar" },
  "chat.uploadFiles": { en: "Upload files…", id: "Unggah berkas…" },
  "chat.searchModels": { en: "Search models", id: "Cari model" },
  "chat.noMatchingModels": { en: "No matching models", id: "Tidak ada model yang cocok" },
  "chat.fetchModelsFirst": {
    en: "Fetch models in Settings to choose a model.",
    id: "Klik Fetch models di Pengaturan untuk memilih model.",
  },
  "chat.attachFailed": { en: "That file could not be opened.", id: "Berkas itu tidak bisa dibuka." },
  "chat.model": { en: "Model", id: "Model" },
  "chat.chooseModel": { en: "Choose model", id: "Pilih model" },
  "chat.send": { en: "Send", id: "Kirim" },
  "selection.aria": { en: "Selected text actions", id: "Tindakan untuk teks terpilih" },
  "selection.explain": { en: "Explain", id: "Jelaskan" },
  "selection.summarize": { en: "Summarize", id: "Ringkas" },
  "selection.translateGroup": {
    en: "Translate selection",
    id: "Terjemahkan teks terpilih",
  },
  "selection.customPlaceholder": {
    en: "Ask about selection",
    id: "Tanya tentang teks terpilih",
  },
  "selection.customAria": { en: "Custom question", id: "Pertanyaan sendiri" },
  "library.label": { en: "Library", id: "Pustaka" },
  "library.tabs": { en: "Library views", id: "Tampilan pustaka" },
  "library.tabLibrary": { en: "Library", id: "Pustaka" },
  "library.tabPages": { en: "Pages", id: "Halaman" },
  "library.tabOutline": { en: "Outline", id: "Ikhtisar" },
  "library.hide": { en: "Hide library", id: "Sembunyikan pustaka" },
  "library.resize": { en: "Resize library", id: "Ubah lebar pustaka" },
  "library.show": { en: "Show library", id: "Tampilkan pustaka" },
  "library.showInspector": { en: "Show inspector", id: "Tampilkan inspektur" },
  "library.search": { en: "Search documents", id: "Cari dokumen" },
  "library.sort": { en: "Sort documents", id: "Urutkan dokumen" },
  "library.sortName": { en: "Name", id: "Nama" },
  "library.sortRecent": { en: "Recent", id: "Terbaru" },
  "library.allDocuments": { en: "All Documents", id: "Semua Dokumen" },
  "library.recent": { en: "Recently Opened", id: "Baru Dibuka" },
  "library.favorites": { en: "Favorites", id: "Favorit" },
  "library.reading": { en: "Reading", id: "Sedang Dibaca" },
  "library.collections": { en: "Collections", id: "Koleksi" },
  "library.newCollection": { en: "New Collection", id: "Koleksi Baru" },
  "library.openNow": { en: "Open Now", id: "Terbuka Sekarang" },
  "library.empty": { en: "Open a PDF to start this library.", id: "Buka PDF untuk memulai pustaka ini." },
  "library.noPages": { en: "No pages", id: "Tidak ada halaman" },
  "library.noMatches": { en: "No documents match.", id: "Tidak ada dokumen yang cocok." },
  "library.progress": { en: "Page {page} of {pages}", id: "Halaman {page} dari {pages}" },
  "library.moreActions": { en: "More actions", id: "Tindakan lain" },
  "library.open": { en: "Open", id: "Buka" },
  "library.rename": { en: "Rename", id: "Ganti Nama" },
  "library.favorite": { en: "Add to Favorites", id: "Tambahkan ke Favorit" },
  "library.unfavorite": { en: "Remove from Favorites", id: "Hapus dari Favorit" },
  "library.moveTo": { en: "Move to", id: "Pindahkan ke" },
  "library.noCollection": { en: "No Collection", id: "Tanpa Koleksi" },
  "library.remove": { en: "Remove from Library", id: "Hapus dari Pustaka" },
  "library.deleteCollection": { en: "Delete Collection", id: "Hapus Koleksi" },
  "library.deleteCollectionConfirm": { en: "Delete \"{name}\"?", id: "Hapus \"{name}\"?" },
  "library.cancel": { en: "Cancel", id: "Batal" },
  "library.addTitle": { en: "Add a title", id: "Tambah judul" },
  "library.extractTitle": { en: "Extract title", id: "Judul ekstrak" },
  "outline.empty": { en: "This PDF has no bookmarks.", id: "PDF ini tidak punya penanda halaman." },
  "outline.toggle": { en: "Show or hide this section", id: "Tampilkan atau sembunyikan bagian ini" },
  "library.name": { en: "Document", id: "Dokumen" },
  "library.pages": { en: "Pages", id: "Halaman" },
  "library.pageCount": { en: "{count} pages", id: "{count} halaman" },
  "library.onePage": { en: "1 page", id: "1 halaman" },
  "library.identity": { en: "File identity", id: "Identitas berkas" },
  "library.localOnly": {
    en: "Details come from the open file. Nothing leaves this Mac.",
    id: "Detail berasal dari berkas yang terbuka. Tidak ada yang keluar dari Mac ini.",
  },
  "library.extracts": { en: "Extracts", id: "Ekstrak" },
  "library.info": { en: "Info", id: "Info" },
  "library.noExtracts": {
    en: "Highlight text in the PDF to collect it here.",
    id: "Sorot teks di PDF untuk mengumpulkannya di sini.",
  },
  "library.noQuote": { en: "Text was not captured for this mark.", id: "Teks tidak tersimpan untuk tanda ini." },
  "library.copy": { en: "Copy", id: "Salin" },
  "library.copied": { en: "Copied", id: "Tersalin" },
  "annotations.label": { en: "Annotations", id: "Anotasi" },  "annotations.markup": { en: "Mark up text", id: "Tandai teks" },
  "annotations.highlight": { en: "Highlight", id: "Sorot" },
  "annotations.highlightColor": { en: "Highlight color", id: "Warna sorot" },
  "annotations.colorYellow": { en: "Yellow", id: "Kuning" },
  "annotations.colorGreen": { en: "Green", id: "Hijau" },
  "annotations.colorBlue": { en: "Blue", id: "Biru" },
  "annotations.colorPink": { en: "Pink", id: "Merah muda" },
  "annotations.colorOrange": { en: "Orange", id: "Oranye" },
  "annotations.underline": { en: "Underline", id: "Garis bawah" },
  "annotations.strikethrough": { en: "Strikethrough", id: "Coret teks" },
  "annotations.note": { en: "Sticky note", id: "Catatan tempel" },
  "annotations.ink": { en: "Draw", id: "Gambar" },
  "annotations.delete": { en: "Remove", id: "Hapus" },
  "annotations.deleteAria": {
    en: "Delete annotation on page {page}",
    id: "Hapus anotasi di halaman {page}",
  },
  "annotations.openNote": {
    en: "Open note on page {page}",
    id: "Buka catatan di halaman {page}",
  },
  "annotations.noteEditor": { en: "Note", id: "Catatan" },
  "annotations.notePlaceholder": { en: "Write a note…", id: "Tulis catatan…" },
  "annotations.deleteNote": { en: "Delete note", id: "Hapus catatan" },
  "annotations.confirmDelete": { en: "Confirm delete", id: "Konfirmasi hapus" },
  "annotations.closeNote": { en: "Close note", id: "Tutup catatan" },
  "annotations.readFailed": {
    en: "Annotations could not be loaded.",
    id: "Anotasi tidak dapat dimuat.",
  },
  "annotations.saveFailed": {
    en: "The annotation could not be saved. Local storage may be full.",
    id: "Anotasi tidak dapat disimpan. Penyimpanan lokal mungkin penuh.",
  },
  "annotations.deleteFailed": {
    en: "The annotation could not be deleted.",
    id: "Anotasi tidak dapat dihapus.",
  },
  "annotations.markupFailed": {
    en: "That selection could not be marked.",
    id: "Teks terpilih tidak dapat ditandai.",
  },
  "settings.title": { en: "AI settings", id: "Pengaturan AI" },
  "settings.connection": { en: "AI Connection", id: "Koneksi AI" },
  "settings.preferences": { en: "Preferences", id: "Preferensi" },
  "settings.close": { en: "Close settings", id: "Tutup pengaturan" },
  "settings.showApiKey": { en: "Show API key", id: "Tampilkan kunci API" },
  "settings.hideApiKey": { en: "Hide API key", id: "Sembunyikan kunci API" },
  "settings.subtitle": {
    en: "Connect any OpenAI-compatible service.",
    id: "Hubungkan layanan apa pun yang kompatibel dengan OpenAI.",
  },
  "settings.baseUrl": { en: "Base URL", id: "Base URL" },
  "settings.apiKey": { en: "API key", id: "Kunci API" },
  "settings.show": { en: "Show", id: "Tampilkan" },
  "settings.hide": { en: "Hide", id: "Sembunyikan" },
  "settings.apiHelp": {
    en: "Stored locally in this app’s web data.",
    id: "Disimpan lokal di data web aplikasi ini.",
  },
  "settings.model": { en: "Model", id: "Model" },
  "settings.fetchModels": { en: "Fetch models", id: "Ambil model" },
  "chat.contextEstimate": {
    en: "Estimated input tokens. Image estimates vary by model.",
    id: "Perkiraan token masukan. Estimasi gambar berbeda menurut model.",
  },
  "settings.theme": { en: "Theme", id: "Tema" },
  "settings.themeSystem": { en: "System", id: "Sistem" },
  "settings.themeLight": { en: "Light", id: "Terang" },
  "settings.themeDark": { en: "Dark", id: "Gelap" },
  "settings.language": { en: "Language", id: "Bahasa" },
  "settings.languageSystem": { en: "System", id: "Sistem" },
  "settings.languageEn": { en: "English", id: "English" },
  "settings.languageId": { en: "Bahasa Indonesia", id: "Bahasa Indonesia" },
  "settings.cancel": { en: "Cancel", id: "Batal" },
  "settings.save": { en: "Save", id: "Simpan" },
  "settings.chatHistory": { en: "Chat history", id: "Riwayat chat" },
  "settings.chatHistoryEmpty": {
    en: "No saved chats.",
    id: "Belum ada riwayat chat.",
  },
  "settings.chatHistorySize": {
    en: "{size} across {count} documents",
    id: "{size} di {count} dokumen",
  },
  "settings.chatHistorySizeOne": {
    en: "{size} in 1 document",
    id: "{size} di 1 dokumen",
  },
  "settings.chatPairs": { en: "{count} exchanges", id: "{count} pertukaran" },
  "settings.chatPairsOne": { en: "1 exchange", id: "1 pertukaran" },
  "settings.clearChatHistory": { en: "Clear all history", id: "Hapus semua riwayat" },
  "settings.clearHistoryTitle": {
    en: "Clear all chat history?",
    id: "Hapus semua riwayat chat?",
  },
  "settings.clearChatHistoryConfirm": {
    en: "Chat history for all PDFs will be deleted. This cannot be undone. Settings and API keys will be kept.",
    id: "Riwayat chat semua PDF akan dihapus. Tindakan ini tidak bisa dibatalkan. Pengaturan dan kunci API tetap disimpan.",
  },
  "settings.deleteChat": { en: "Delete", id: "Hapus" },
  "settings.deleteChatAria": {
    en: "Delete chat history for {name}",
    id: "Hapus riwayat chat untuk {name}",
  },
  "drop.overlay": { en: "Drop PDF to open", id: "Lepaskan PDF untuk membuka" },
  "viewer.loading": { en: "Loading PDF…", id: "Memuat PDF…" },
  "viewer.passwordTitle": { en: "Password required", id: "Kata sandi diperlukan" },
  "viewer.passwordPrompt": {
    en: "This PDF is protected. Enter its password to open it.",
    id: "PDF ini dilindungi. Masukkan kata sandinya untuk membuka.",
  },
  "viewer.passwordIncorrect": {
    en: "That password did not work. Try again.",
    id: "Kata sandi salah. Coba lagi.",
  },
  "viewer.passwordOpen": { en: "Open", id: "Buka" },
  "viewer.passwordLabel": { en: "Password", id: "Kata sandi" },
  "viewer.passwordRequired": {
    en: "This PDF is password-protected. Open it again to enter the password.",
    id: "PDF ini dilindungi kata sandi. Buka lagi untuk memasukkan kata sandi.",
  },
  "viewer.choosePdf": { en: "Choose a PDF file.", id: "Pilih file PDF." },
  "viewer.openFailed": { en: "The PDF could not be opened.", id: "PDF tidak dapat dibuka." },
  "ai.noStream": {
    en: "The server returned no response stream.",
    id: "Server tidak mengirim aliran respons.",
  },
  "ai.enterBase": { en: "Enter a Base URL first.", id: "Isi Base URL dulu." },
  "ai.modelsUnsupported": {
    en: "The models endpoint returned an unsupported response.",
    id: "Endpoint models mengembalikan respons yang tidak didukung.",
  },
  "ai.enterBaseSettings": {
    en: "Enter a Base URL in Settings.",
    id: "Isi Base URL di Pengaturan.",
  },
  "ai.enterModelSettings": {
    en: "Choose or enter a model in Settings.",
    id: "Pilih atau isi model di Pengaturan.",
  },
  "ai.malformed": {
    en: "The server returned malformed streaming data.",
    id: "Server mengirim data streaming yang rusak.",
  },
  "ai.modelError": { en: "The model returned an error.", id: "Model mengembalikan error." },
  "ai.nativeUnavailable": {
    en: "Native network transport is unavailable.",
    id: "Transport jaringan native tidak tersedia.",
  },
  "ai.requestIncomplete": {
    en: "The request did not complete.",
    id: "Permintaan tidak selesai.",
  },
  "settings.invalidBase": {
    en: "Use an http:// or https:// Base URL.",
    id: "Gunakan Base URL http:// atau https://.",
  },
  "settings.invalidBaseUrl": {
    en: "Enter a valid Base URL.",
    id: "Isi Base URL yang valid.",
  },
  "settings.enterModel": { en: "Enter a model.", id: "Isi model." },
  "settings.loadingModels": { en: "Loading models…", id: "Memuat model…" },
  "settings.noModels": {
    en: "No models returned. You can enter one.",
    id: "Tidak ada model. Kamu bisa mengisinya manual.",
  },
  "settings.fetchFailed": { en: "Could not fetch models.", id: "Gagal mengambil model." },
  "settings.foundOne": { en: "Found {count} model.", id: "Ditemukan {count} model." },
  "settings.foundMany": { en: "Found {count} models.", id: "Ditemukan {count} model." },
  "sidebar.noModel": {
    en: "Choose a model before sending your question.",
    id: "Pilih model sebelum mengirim pertanyaan.",
  },
  "sidebar.stopped": {
    en: "Response stopped. Your question is still in the conversation.",
    id: "Respons dihentikan. Pertanyaanmu tetap ada di percakapan.",
  },
  "sidebar.checkSettings": { en: "Check settings, then retry.", id: "Periksa pengaturan, lalu coba lagi." },
  "sidebar.imageHint": {
    en: "If this model does not accept images, choose a vision model in Settings.",
    id: "Jika model ini tidak menerima gambar, pilih model vision di Pengaturan.",
  },
  "sidebar.thinking": { en: "Thinking…", id: "Berpikir…" },
  "sidebar.you": { en: "You", id: "Kamu" },
  "sidebar.assistant": { en: "Assistant", id: "Asisten" },
  "sidebar.imageFrom": { en: "Image from", id: "Gambar dari" },
  "sidebar.pdfExcerpt": { en: "PDF excerpt", id: "Cuplikan PDF" },
  "sidebar.sharing": { en: "Sharing", id: "Membagikan" },
  "sidebar.noExtractableText": {
    en: "This PDF has no extractable text. Use Select from screen to send a picture instead.",
    id: "PDF ini tidak punya teks yang bisa dibaca. Gunakan Pilih dari layar untuk mengirim gambar.",
  },
  "sidebar.thisPdf": { en: "this PDF", id: "PDF ini" },
  "sidebar.selectedText": { en: "selected text", id: "teks terpilih" },
  "prompt.explain": {
    en: "Explain this passage in plain language.",
    id: "Jelaskan bagian ini dengan bahasa sederhana.",
  },
  "prompt.summarize": {
    en: "Summarize this passage and keep the key points.",
    id: "Ringkas bagian ini dan pertahankan poin utamanya.",
  },
  "prompt.translateId": {
    en: "Translate this passage into Indonesian.",
    id: "Terjemahkan bagian ini ke bahasa Indonesia.",
  },
  "prompt.translateEn": {
    en: "Translate this passage into English.",
    id: "Terjemahkan bagian ini ke bahasa Inggris.",
  },
  "followUp.moreDetail": {
    en: "Explain this in more detail",
    id: "Jelaskan lebih rinci",
  },
  "followUp.example": { en: "Give a concrete example", id: "Beri contoh konkret" },
  "followUp.takeaway": { en: "What is the key takeaway?", id: "Apa poin utamanya?" },
  "followUp.summarize": { en: "Summarize this document", id: "Ringkas dokumen ini" },
  "followUp.keyPoints": { en: "What are the key points?", id: "Apa saja poin utamanya?" },
  "followUp.conclusion": { en: "Explain the conclusion", id: "Jelaskan kesimpulannya" },
} as const;

export type StringKey = keyof typeof strings;

let language: Language = "en";

export function resolveLanguage(preference: LanguagePreference): Language {
  if (preference === "en" || preference === "id") {
    return preference;
  }
  const preferred = typeof navigator === "undefined" ? "en" : navigator.language;
  return preferred.toLowerCase().startsWith("id") ? "id" : "en";
}

export function setLanguage(next: Language): void {
  language = next;
  if (typeof document !== "undefined") {
    document.documentElement.lang = next;
  }
}

export function activeLanguage(): Language {
  return language;
}

export function t(
  key: StringKey,
  params: Record<string, string | number> = {},
): string {
  let text: string = strings[key][language];
  for (const [name, value] of Object.entries(params)) {
    text = text.replaceAll(`{${name}}`, String(value));
  }
  return text;
}

export function applyTranslations(root: ParentNode = document): void {
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n]")) {
    const key = element.dataset.i18n as StringKey | undefined;
    if (key !== undefined && key in strings) {
      element.textContent = t(key);
    }
  }
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-placeholder]")) {
    const key = element.dataset.i18nPlaceholder as StringKey | undefined;
    if (key !== undefined && key in strings) {
      element.setAttribute("placeholder", t(key));
    }
  }
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-aria-label]")) {
    const key = element.dataset.i18nAriaLabel as StringKey | undefined;
    if (key !== undefined && key in strings) {
      element.setAttribute("aria-label", t(key));
    }
  }
  for (const element of root.querySelectorAll<HTMLElement>("[data-i18n-title]")) {
    const key = element.dataset.i18nTitle as StringKey | undefined;
    if (key !== undefined && key in strings) {
      element.setAttribute("title", t(key));
    }
  }
}

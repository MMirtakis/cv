/* Client-side receipt helpers: compress image + parse OCR text into fields. */
window.IsozugioOcr = (() => {
  const TESSERACT_CDN =
    "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

  let tesseractLoading = null;

  function loadTesseract() {
    if (window.Tesseract) return Promise.resolve(window.Tesseract);
    if (tesseractLoading) return tesseractLoading;
    tesseractLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = TESSERACT_CDN;
      script.async = true;
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => reject(new Error("Αποτυχία φόρτωσης OCR"));
      document.head.appendChild(script);
    });
    return tesseractLoading;
  }

  function compressImage(file, maxWidth = 1400, quality = 0.72) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Μη έγκυρη εικόνα"));
      };
      img.src = url;
    });
  }

  function parseAmount(text) {
    const patterns = [
      /(?:σύνολο|total|amount|ποσό|πληρωτέο|payable)[^\d]{0,20}(\d{1,5}[.,]\d{2})/gi,
      /€\s*(\d{1,5}[.,]\d{2})/g,
      /(\d{1,5}[.,]\d{2})\s*€/g,
      /\b(\d{1,5}[.,]\d{2})\b/g,
    ];
    const found = [];
    for (const re of patterns) {
      let m;
      const r = new RegExp(re.source, re.flags);
      while ((m = r.exec(text)) !== null) {
        const raw = m[1].replace(",", ".");
        const n = Number(raw);
        if (Number.isFinite(n) && n > 0 && n < 100000) found.push(n);
      }
      if (found.length) break;
    }
    if (!found.length) return null;
    return found.sort((a, b) => b - a)[0];
  }

  function parseDate(text) {
    const patterns = [
      /\b(\d{1,2})[./-](\d{1,2})[./-](\d{4})\b/,
      /\b(\d{4})[./-](\d{1,2})[./-](\d{1,2})\b/,
    ];
    for (const re of patterns) {
      const m = text.match(re);
      if (!m) continue;
      let y;
      let mo;
      let d;
      if (m[1].length === 4) {
        y = Number(m[1]);
        mo = Number(m[2]);
        d = Number(m[3]);
      } else {
        d = Number(m[1]);
        mo = Number(m[2]);
        y = Number(m[3]);
      }
      if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) continue;
      return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return null;
  }

  function parseTitle(text) {
    const lines = text
      .split(/\n+/)
      .map((l) => l.trim())
      .filter((l) => l.length >= 3 && /[A-Za-zΑ-Ωα-ωΆ-ώ]/.test(l));
    const skip = /σύνολο|total|amount|ημερομηνία|date|αφμ|vat|τιμολόγιο|invoice|page/i;
    for (const line of lines.slice(0, 8)) {
      if (skip.test(line)) continue;
      if (/^\d+([.,]\d+)?$/.test(line)) continue;
      return line.slice(0, 80);
    }
    return lines[0] ? lines[0].slice(0, 80) : null;
  }

  function matchCategory(text, categories) {
    const lower = text.toLowerCase();
    for (const cat of categories) {
      if (lower.includes(String(cat).toLowerCase())) return cat;
    }
    const hints = [
      [/δεη|ρεύμα|ενέργεια|ηλεκτρ/i, "Λογαριασμοί"],
      [/νερό|ύδρευση|eya|ευδαπ/i, "Λογαριασμοί"],
      [/super|αβ|σκλαβενίτη|masoutis|market|grocery/i, "Σούπερ μάρκετ"],
      [/ενοίκιο|rent/i, "Ενοίκιο"],
      [/benz|fuel|καύσιμ|shell|bp |aegean/i, "Μετακινήσεις"],
      [/pharmacy|φαρμακ|ιατρ/i, "Υγεία"],
    ];
    for (const [re, name] of hints) {
      if (re.test(text) && categories.includes(name)) return name;
    }
    return null;
  }

  async function recognize(dataUrl, onProgress) {
    const Tesseract = await loadTesseract();
    const result = await Tesseract.recognize(dataUrl, "eng+ell", {
      logger: (m) => {
        if (m.status === "recognizing text" && onProgress) {
          onProgress(Math.round((m.progress || 0) * 100));
        }
      },
    });
    return result?.data?.text || "";
  }

  function parseFields(text, categories) {
    return {
      title: parseTitle(text),
      amount: parseAmount(text),
      date: parseDate(text),
      category: matchCategory(text, categories),
      raw: text,
    };
  }

  return { compressImage, recognize, parseFields };
})();

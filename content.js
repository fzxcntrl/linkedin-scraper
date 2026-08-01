// LinkedIn Lead Capture - content script
// Reads data already rendered on the page in your own logged-in session.
// NOTE: LinkedIn frequently changes its internal CSS class names, so this
// uses structural/attribute-based selectors with fallbacks rather than
// relying on specific obfuscated class names. If LinkedIn changes its
// markup, the SELECTORS block below is the only place that should need updating.

(function () {
  const STORAGE_KEY = "li_leads";

  function cleanText(t) {
    if (!t) return "";
    return t.replace(/\s+/g, " ").trim();
  }

  function getProfileUrlFromAnchor(a) {
    if (!a) return "";
    try {
      const u = new URL(a.href, location.href);
      return (u.origin + u.pathname).replace(/\/$/, "");
    } catch (e) {
      return a.href || "";
    }
  }

  // Climb up from the profile anchor to find the full result card. We don't
  // stop at the FIRST ancestor that looks card-like, because that tends to
  // be just the name+headline+location block — cutting off the "Current: X
  // at Y" and "mutual connection" lines that render further down in the same
  // card. Instead we keep climbing and remember the LARGEST ancestor that's
  // still a plausible single-card size, stopping once we'd clearly be
  // spanning into a neighboring card.
  function findCardContainer(anchor) {
    let el = anchor;
    let best = null;
    for (let i = 0; i < 10; i++) {
      if (!el.parentElement) break;
      el = el.parentElement;
      const rawText = el.innerText || "";
      const textLen = cleanText(rawText).length;
      const lineCount = rawText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean).length;
      if (textLen > 15 && textLen < 900 && lineCount >= 3) {
        best = el;
      } else if (textLen >= 900) {
        break;
      }
    }
    return best || anchor.parentElement || anchor;
  }

  // ---- Scrape a LinkedIn people search-results page ----
  function scrapeSearchResults() {
    const anchors = Array.from(document.querySelectorAll('a[href*="/in/"]'));
    const byUrl = new Map();
    const seenContainers = new Set();

    anchors.forEach((a) => {
      const profileUrl = getProfileUrlFromAnchor(a);
      if (!profileUrl.includes("/in/")) return;

      const card = findCardContainer(a);

      // Split on the RAW (uncleaned) text so line breaks survive, then clean each line.
      const rawText = card.innerText || "";
      const lines = rawText
        .split("\n")
        .map(cleanText)
        .filter(Boolean);
      if (!lines.length) return;

      // First line is the name, often followed by a connection-degree badge
      // on the same line, e.g. "Aditya Jaswani  2nd" or "Aditya Jaswani · 2nd"
      let name = lines[0].replace(/\s*[·•]?\s*(1st|2nd|3rd)\+?\s*$/i, "").trim();
      if (!name || name.length > 60) return; // sanity check: names aren't paragraphs

      // Guard against mutual-connector avatar links that share the same card:
      // only accept this anchor if ITS OWN visible/accessible text actually
      // matches the card's name. A "X is a mutual connection" thumbnail link
      // usually has empty or unrelated own-text (just an <img>), so it fails
      // this check and gets skipped — the real name-link anchor for that same
      // card will pass instead.
      const anchorOwnText = cleanText(a.innerText) || cleanText(a.getAttribute("aria-label") || "");
      const anchorMatchesName =
        anchorOwnText && (anchorOwnText.includes(name) || name.includes(anchorOwnText));
      if (!anchorMatchesName) return;

      // If we've already built a record from this exact container, this is a
      // second valid-looking anchor pointing at the same card — skip the dupe.
      if (seenContainers.has(card)) return;
      seenContainers.add(card);

      const rest = lines.slice(1).filter(
        (l) =>
          l !== name &&
          !/^[·•]?\s*(1st|2nd|3rd)\+?$/i.test(l) &&
          !/mutual connection/i.test(l) &&
          !/^Status is/i.test(l) &&
          !/^(Connect|Follow|Message)$/i.test(l)
      );

      let designation = "";
      let company = "";

      // LinkedIn's current search UI shows an explicit "Current: Title at Company"
      // marker — prefer that when present, it's the most reliable signal.
      // Search for it ANYWHERE within a line (not just at the very start),
      // since it sometimes renders merged onto the same line as other text.
      const currentLine = rest.find((l) => /Current:/i.test(l));
      if (currentLine) {
        const stripped = currentLine.replace(/^.*?Current:\s*/i, "");
        const atMatch = stripped.match(/^(.*?)\s+(?:at|@)\s+(.*)$/i);
        if (atMatch) {
          designation = cleanText(atMatch[1]);
          company = cleanText(atMatch[2]);
        } else {
          designation = cleanText(stripped);
        }
      } else {
        // Fallback: first substantial line after the name is usually the headline
        const headline = rest.find((l) => l.length > 2 && !/^Current:/i.test(l)) || "";
        designation = headline;
        const atMatch = headline.match(/^(.*?)\s+(?:at|@)\s+(.*)$/i);
        if (atMatch) {
          designation = cleanText(atMatch[1]);
          company = cleanText(atMatch[2]);
        }
      }

      // Location: a short line with a comma or a recognizable place keyword,
      // and not the "Current:" line itself
      const locationLine =
        rest.find(
          (l) =>
            !/Current:/i.test(l) &&
            l !== designation &&
            l.length < 70 &&
            (/,/.test(l) || /Area|India|United States|Remote/i.test(l))
        ) || "";

      byUrl.set(profileUrl, {
        name,
        designation,
        company,
        location: locationLine,
        profileUrl,
        capturedAt: new Date().toISOString(),
        source: "search_results",
      });
    });

    return Array.from(byUrl.values());
  }

  // ---- Scrape a single LinkedIn profile page ----
  function scrapeProfilePage() {
    // LinkedIn sometimes has more than one <h1> on the page (e.g. an
    // accessibility-only heading earlier in the DOM with no visible text).
    // Pick the first one that actually renders visible text.
    const headings = Array.from(document.querySelectorAll("h1"));
    let nameEl = null;
    let name = "";
    for (const h of headings) {
      const t = cleanText(h.innerText);
      if (t) {
        nameEl = h;
        name = t.replace(/\s*[·•]?\s*(1st|2nd|3rd)\+?\s*$/i, "").trim();
        break;
      }
    }
    if (!name) return [];

    let designation = "";
    let company = "";
    let location = "";

    // Climb from the name heading to find the "top card" section, but cap
    // how far we go and how many lines we read so we don't pull in
    // unrelated sections like "More profiles for you".
    let container = nameEl.closest("section") || nameEl.parentElement;
    if (container) {
      const rawText = container.innerText || "";
      let candidateLines = rawText.split("\n").map(cleanText).filter(Boolean).slice(0, 10);

      candidateLines = candidateLines.filter(
        (l) =>
          l !== name &&
          !/^[·•]?\s*(1st|2nd|3rd)\+?$/i.test(l) &&
          !/^Contact info$/i.test(l) &&
          !/connections?$/i.test(l) &&
          !/mutual connection/i.test(l) &&
          !/^(Connect|Follow|Message)$/i.test(l)
      );

      const headline = candidateLines[0] || "";
      designation = headline;

      const atMatch = headline.match(/^(.*?)\s+(?:at|@)\s+(.*)$/i);
      if (atMatch) {
        designation = cleanText(atMatch[1]);
        company = cleanText(atMatch[2]);
      }

      location =
        candidateLines.find(
          (l) => l !== headline && l.length < 70 && (/,/.test(l) || /Area|India|United States/i.test(l))
        ) || "";
    }

    // Try to find current company from the "Experience" section if headline didn't have it
    if (!company) {
      const expHeader = Array.from(document.querySelectorAll("h2, h3")).find((h) =>
        /experience/i.test(h.innerText)
      );
      if (expHeader) {
        const section = expHeader.closest("section");
        if (section) {
          const compLink = section.querySelector('a[href*="/company/"]');
          if (compLink) company = cleanText(compLink.innerText).split("\n")[0];
        }
      }
    }

    return [
      {
        name,
        designation,
        company,
        location,
        profileUrl: (location => location)(window.location.href.split("?")[0].replace(/\/$/, "")),
        capturedAt: new Date().toISOString(),
        source: "profile_page",
      },
    ];
  }

  function mergeAndSave(newRecords, callback) {
    chrome.storage.local.get([STORAGE_KEY], (result) => {
      const existing = result[STORAGE_KEY] || [];
      const byUrl = new Map(existing.map((r) => [r.profileUrl, r]));
      newRecords.forEach((r) => {
        if (r.profileUrl) byUrl.set(r.profileUrl, { ...byUrl.get(r.profileUrl), ...r });
      });
      const merged = Array.from(byUrl.values());
      chrome.storage.local.set({ [STORAGE_KEY]: merged }, () => {
        if (callback) callback(merged.length, newRecords.length);
      });
    });
  }

  function runScrape() {
    const isSearch = /\/search\/results\/people\//.test(location.pathname);
    const isProfile = /\/in\//.test(location.pathname);
    let records = [];
    if (isSearch) {
      records = scrapeSearchResults();
      console.log(
        `[LinkedIn Lead Capture] search page: found ${
          document.querySelectorAll('a[href*="/in/"]').length
        } profile links, produced ${records.length} record(s)`,
        records
      );
    } else if (isProfile) {
      records = scrapeProfilePage();
      console.log(`[LinkedIn Lead Capture] profile page: produced ${records.length} record(s)`, records);
    } else {
      console.log("[LinkedIn Lead Capture] not a recognized search or profile page:", location.pathname);
    }
    return records;
  }

  // Respond to popup requests
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.action === "SCRAPE_PAGE") {
      const records = runScrape();
      mergeAndSave(records, (total, added) => {
        sendResponse({ ok: true, added: records.length, total });
      });
      return true; // async response
    }
  });
})();

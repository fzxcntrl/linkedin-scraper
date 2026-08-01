const STORAGE_KEY = "li_leads";

const countNum = document.getElementById("countNum");
const statusEl = document.getElementById("status");
const scanBtn = document.getElementById("scanBtn");
const exportBtn = document.getElementById("exportBtn");
const clearBtn = document.getElementById("clearBtn");

function refreshCount() {
  chrome.storage.local.get([STORAGE_KEY], (result) => {
    const leads = result[STORAGE_KEY] || [];
    countNum.textContent = leads.length;
  });
}

function setStatus(msg, isError) {
  statusEl.textContent = msg;
  statusEl.style.color = isError ? "#c0392b" : "#444";
}

scanBtn.addEventListener("click", () => {
  setStatus("Scanning current tab...");
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab || !tab.url || !tab.url.includes("linkedin.com")) {
      setStatus("Open a LinkedIn search or profile page first.", true);
      return;
    }
    chrome.tabs.sendMessage(tab.id, { action: "SCRAPE_PAGE" }, (response) => {
      if (chrome.runtime.lastError || !response) {
        setStatus("Couldn't read this page. Reload the tab and try again.", true);
        return;
      }
      setStatus(`Captured ${response.added} record(s) from this page. Total: ${response.total}.`);
      refreshCount();
    });
  });
});

exportBtn.addEventListener("click", () => {
  chrome.storage.local.get([STORAGE_KEY], (result) => {
    const leads = result[STORAGE_KEY] || [];
    if (!leads.length) {
      setStatus("No leads captured yet — scan a page first.", true);
      return;
    }
    const rows = leads.map((r) => ({
      Name: r.name || "",
      Designation: r.designation || "",
      Company: r.company || "",
      Location: r.location || "",
      "Profile URL": r.profileUrl || "",
      "Captured At": r.capturedAt || "",
      Source: r.source || "",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [
      { wch: 24 }, // Name
      { wch: 30 }, // Designation
      { wch: 24 }, // Company
      { wch: 24 }, // Location
      { wch: 40 }, // Profile URL
      { wch: 20 }, // Captured At
      { wch: 14 }, // Source
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Leads");
    const filename = `linkedin_leads_${new Date().toISOString().slice(0, 10)}.xlsx`;
    XLSX.writeFile(wb, filename);
    setStatus(`Exported ${leads.length} leads to ${filename}`);
  });
});

clearBtn.addEventListener("click", () => {
  chrome.storage.local.set({ [STORAGE_KEY]: [] }, () => {
    setStatus("All captured data cleared.");
    refreshCount();
  });
});

refreshCount();

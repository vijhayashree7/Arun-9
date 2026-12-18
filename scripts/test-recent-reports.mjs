let cookie = "";
async function api(p, o = {}) {
  const r = await fetch("http://localhost:3000" + p, { ...o, headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}) } });
  const sc = r.headers.get("set-cookie");
  if (sc) cookie = sc.split(";")[0];
  return r;
}
(async () => {
  await api("/api/auth", { method: "POST", body: JSON.stringify({ email: "admin@inspections.demo", password: "ArunTech@123" }) });
  const list = await (await api("/api/ect")).json();
  const row = list.items.find((x) => x.reportNumber === "ZZTEST-ECT-1");
  for (let i = 0; i < 5; i++) {
    const payload = {
      reportNumber: "ZZTEST-ECT-1",
      clientId: row.clientId,
      plantId: row.plantId,
      location: "Vapi",
      inspectionDate: row.inspectionDate,
      inspectorName: "",
      formState: { resultConclusion: "edit tick " + i },
    };
    const res = await api("/api/ect/" + row.id, { method: "PUT", body: JSON.stringify(payload) });
    if (res.status !== 200) { console.log("PUT fail", res.status); break; }
  }
  const s = await (await api("/api/employee-summary")).json();
  const entries = s.recentList.filter((r) => r.reportNumber === "ZZTEST-ECT-1");
  console.log("Recent Reports entries for ZZTEST-ECT-1 after 5 autosaves:", entries.length, entries[0]?.module, "| total recentList:", s.recentList.length);
  const modules = {};
  for (const r of s.recentList) modules[r.module] = (modules[r.module] || 0) + 1;
  console.log("modules present in Recent Reports:", JSON.stringify(modules));
})();

const { JSDOM } = require("jsdom"), fs = require("fs"), assert = require("assert");
const dir = __dirname + "/../";
const Store = require(dir + "store.js");
const S = Store.settings();

// Logique
const old = Store.migrate([{ id: "a", title: "v1", priority: 1, done: true, mails: [] }], S)[0];
assert.deepEqual([old.priority, old.state], [8, "done"]);
let l = Store.apply([], { type: "add", title: "T", folder: "imap://x/INBOX/A", mails: [{ mid: "m1", subject: "s" }] }, S);
assert.equal(Store.apply(l, { type: "moved", mids: ["m1"], from: l[0].folder, to: "imap://x/INBOX/B" }, S)[0].folder, "imap://x/INBOX/B");
assert.equal(Store.apply(l, { type: "folderMoved", from: "imap://x/INBOX", to: "imap://x/Boite" }, S)[0].folder, "imap://x/Boite/A");
assert.equal(Store.filter(l, S, { view: "sub", folder: "imap://x/INBOX", today: "2026-12-25" }).length, 1);
assert.equal(Store.filter(l, S, { view: "hot", today: "2026-12-25" }).length, 0);
const rep = Store.report(l, S, "2026-12-25");
assert.match(rep.body, /<b>INBOX<\/b><ul><li><b>A<\/b><ul><li>- \[5\] T \(à faire\)<br>mail : s<\/li>/);
const fini = Store.apply(l, { type: "update", id: l[0].id, completed: "2026-12-25" }, S)[0];
assert.equal(fini.state, "done");
assert.equal(Store.apply([fini], { type: "update", id: fini.id, state: "todo" }, S)[0].completed, "");
assert.equal(Store.filter(l, S, { text: "zzz", today: "2026-12-25" }).length, 0);

console.log("TÂCHES HISTORIQUES OK");

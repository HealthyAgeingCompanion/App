// A stand-in for the Claude API, for testing only. Plays back the made-up
// people in personas.js and records which calls the app made.
const http = require("http");
const personas = require("./personas");
const calls = [];

function personaOf(body) {
  const all = JSON.stringify(body.messages);
  return Object.keys(personas).find((n) => all.includes(n)) || "Geoffrey";
}

http.createServer((req, res) => {
  if (req.url === "/calls") { res.end(JSON.stringify(calls)); return; }
  let buf = "";
  req.on("data", (d) => (buf += d));
  req.on("end", () => {
    const body = JSON.parse(buf);
    const name = personaOf(body);
    const p = personas[name];
    const system = String(body.system || "");
    let out;
    if (system.startsWith("You are a fact-checking pass")) {
      calls.push({ name, kind: "fact-check" });
      out = { content: [{ type: "text", text: "<verified_plan>" + body.messages[0].content + "</verified_plan>" }], stop_reason: "end_turn" };
    } else if (system.startsWith("You turn a finished")) {
      calls.push({ name, kind: "structure" });
      out = { content: [{ type: "tool_use", id: "t1", name: "plan_report", input: p.raw }], stop_reason: "tool_use" };
    } else {
      const answered = body.messages.filter((m) => m.role === "user").length - 1;
      const hasSearch = Boolean(body.tools);
      calls.push({ name, kind: "chat", messages: body.messages.length, hasSearch });
      let text, searches = 0;
      if (answered < p.answers.length) {
        text = answered === 0 ? `Hello ${name}. This is general guidance, not medical advice. How active are you in a normal week?` : "Thank you. Tell me a bit more?";
      } else if (!hasSearch && p.planWithoutSearch) {
        text = p.planWithoutSearch;
      } else {
        text = p.plan; searches = hasSearch ? 2 : 0;
      }
      out = { content: [{ type: "text", text }], stop_reason: "end_turn", usage: { server_tool_use: { web_search_requests: searches } } };
    }
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(out));
  });
}).listen(4010, () => console.log("fake AI on 4010"));

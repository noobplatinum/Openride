const http = require("http");
const os = require("os");
const Gun = require("gun");

const port = Number(process.env.OPENRIDE_RELAY_PORT || 8765);

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, service: "openride-gun-relay" }));
    return;
  }
  res.writeHead(200, { "content-type": "text/plain" });
  res.end("OpenRide GunDB relay is running. Use /gun as the peer endpoint.");
});

Gun({ web: server, file: "relay-data", radisk: true });

server.listen(port, "0.0.0.0", () => {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((item) => item && item.family === "IPv4" && !item.internal)
    .map((item) => item.address);

  console.log(`OpenRide GunDB relay listening on http://127.0.0.1:${port}/gun`);
  for (const address of addresses) {
    console.log(`LAN relay URL: http://${address}:${port}/gun`);
  }
});

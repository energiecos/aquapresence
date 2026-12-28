// Static checks for the two release templates. Never read a NAS .env file or secret.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsers } from "prettier/plugins/yaml";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const { version } = JSON.parse(read("apps/api/package.json"));

// Only the YAML subset used in the two templates is supported here.
function decode(node) {
  const { type, value, children } = node;
  if (type === "mapping") {
    const obj = Object.create(null);
    for (const pair of children) {
      const [k, v] = pair.children.map(decode);
      assert(!Object.hasOwn(obj, k), "Duplicate key " + k);
      obj[k] = v;
    }
    return obj;
  }
  if (type === "sequence" || type === "flowSequence") return children.map(decode);
  if (type === "quoteDouble" || type === "quoteSingle") return value;
  if (type === "plain") {
    if (/^(true|false|[0-9]+)$/.test(value)) return JSON.parse(value);
    return value;
  }
  if (type === "mappingValue" && !children.length) return null; // `caddy_data:`
  assert.equal(children?.length, 1, type);
  return decode(children[0]);
}

const secret = "/run/secrets/initial_admin_password";
function checkApp(doc, service, behindHostProxy) {
  assert.equal(service.read_only, true);
  assert.deepEqual(service.cap_drop, ["ALL"]);
  assert(service.security_opt.includes("no-new-privileges:true"));
  assert(service.volumes.includes("./data:/data"));
  assert(service.pids_limit > 0 && service.mem_limit);
  // Synology kernels have no CFS quota: Docker refuses to create a container that sets one.
  assert.equal(Object.hasOwn(service, "cpus"), !behindHostProxy, "cpus: VPS only");
  const env = service.environment;
  assert.equal(env.ADMIN_INITIAL_PASSWORD_FILE, secret);
  assert(!Object.hasOwn(env, "ADMIN_INITIAL_PASSWORD"));
  const net = doc.networks.aquapresence.ipam.config[0];
  if (behindHostProxy) {
    // The host proxy reaches the container through the fixed gateway, which must be the trusted one.
    assert.deepEqual(service.ports, ["127.0.0.1:8095:3000"]);
    assert(env.TRUSTED_PROXY.includes(net.gateway), "TRUSTED_PROXY must be the network gateway");
  } else assert(!service.ports, "The VPS app must only be reachable through Caddy");
  if (service.build) {
    assert.equal(service.build.context, ".");
    assert.equal(service.build.dockerfile, "Dockerfile");
    assert.equal(service.image, "aquapresence:" + version);
  } else assert(service.image.includes("aquapresence:" + version + "}"));
  if (service.secrets) {
    assert.deepEqual(service.secrets, ["initial_admin_password"]);
    assert.equal(doc.secrets.initial_admin_password.file, "./secrets/admin_password.txt");
  } else assert(service.volumes.includes("./secrets/admin_password.txt:" + secret + ":ro"));
  return env;
}
const parse = (name) => {
  const tree = parsers.yaml.parse(read(name));
  assert.equal(tree.children.length, 1);
  return decode(tree.children[0].children.find((node) => node.type === "documentBody"));
};

const synology = parse("docker-compose.synology.yml");
const nasEnv = checkApp(synology, synology.services.aquapresence, true);
assert.equal(nasEnv.AUTO_PURGE_TRASH, "true");
assert.equal(nasEnv.WEB_PUSH_ENABLED, "false");
assert.equal(nasEnv.APP_ORIGIN, "");
console.log("docker-compose.synology.yml OK");

const generic = parse("docker-compose.yml");
const env = checkApp(generic, generic.services.aquapresence, true);
assert.equal(env.AUTO_PURGE_TRASH, "${AUTO_PURGE_TRASH:-true}");
assert.equal(env.WEB_PUSH_ENABLED, "${WEB_PUSH_ENABLED:-false}");
console.log("docker-compose.yml OK");

const vps = parse("docker-compose.vps.yml");
const vpsEnv = checkApp(vps, vps.services.aquapresence, false);
const caddy = vps.services.caddy;
assert.equal(vpsEnv.TRUSTED_PROXY, caddy.networks.aquapresence.ipv4_address);
assert(vpsEnv.APP_ORIGIN.startsWith("https://${AQUAPRESENCE_DOMAIN:?"));
assert.match(caddy.image, /^caddy:[0-9.]+-alpine@sha256:[0-9a-f]{64}$/);
assert.equal(caddy.read_only, true);
assert.deepEqual(caddy.cap_drop, ["ALL"]);
assert.deepEqual(caddy.cap_add, ["NET_BIND_SERVICE"]);
assert(caddy.volumes.includes("./deploy/Caddyfile:/etc/caddy/Caddyfile:ro"));
assert.equal(caddy.depends_on.aquapresence.condition, "service_healthy");
assert.match(read("deploy/Caddyfile"), /reverse_proxy aquapresence:3000/);
assert.match(read("deploy/Caddyfile"), /read_header 10s/);
assert.match(read("deploy/Caddyfile"), /calendar\/feed\/REDACTED/); // the address of a calendar is its key
console.log("docker-compose.vps.yml OK");

// The guide must build the very tag the Compose files start.
for (const [, tag] of read("docs/DEPLOIEMENT.md").matchAll(/aquapresence[:-](\d+\.\d+\.\d+)/gi))
  assert.equal(tag, version, "Outdated version in docs/DEPLOIEMENT.md");
console.log("docs/DEPLOIEMENT.md OK");

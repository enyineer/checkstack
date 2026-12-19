/**
 * Connection info for every service in `docker-compose-it.yml`.
 *
 * Defaults match the compose file exactly (host ports 25000-25999, TEST-ONLY
 * credentials). Only the host and port are overridable, per service, through
 * `CHECKSTACK_IT_<SERVICE>_HOST` / `CHECKSTACK_IT_<SERVICE>_PORT` (for example
 * `CHECKSTACK_IT_MYSQL_PORT=3306`), so the suites can run against a different
 * stack. The result is validated with zod so a typo in an env var fails loudly.
 *
 * Not here on purpose: HTTP, TCP, TLS, gRPC and webhook targets and the RCON
 * server run IN-PROCESS (see `startTestHttpServer`, `selfSignedTls`,
 * `startTestRconServer`); they need no container.
 */
import path from "node:path";
import { z } from "zod";

/** Repo root, resolved from this file (core/test-utils-backend/src/it). */
const REPO_ROOT = path.resolve(import.meta.dir, "../../../..");
const SSH_FIXTURES = path.join(REPO_ROOT, "test-fixtures/it/ssh");

const Port = z.number().int().min(1).max(65_535);

const Endpoint = z.object({ host: z.string().min(1), port: Port });

const MysqlService = Endpoint.extend({
  user: z.string(),
  password: z.string(),
  rootPassword: z.string(),
  database: z.string(),
  /** `mysql://ituser:...@host:port/checkstack_it` */
  url: z.string(),
});

const PostgresService = Endpoint.extend({
  user: z.string(),
  password: z.string(),
  database: z.string(),
  url: z.string(),
});

const RedisService = Endpoint.extend({
  /** ACL user `default`: authenticated with `password`, full access. */
  user: z.string(),
  password: z.string(),
  /** ACL user `itreader`: read-only (+ping, +info). */
  readerUser: z.string(),
  readerPassword: z.string(),
  url: z.string(),
  readerUrl: z.string(),
});

const SshService = Endpoint.extend({
  /** One account that accepts BOTH password and public-key auth. */
  passwordUser: z.string(),
  password: z.string(),
  keyUser: z.string(),
  /** Absolute path to the ed25519 private key (OpenSSH format). */
  keyPath: z.string(),
  /** Absolute path to an RSA private key (PEM) for the same user. */
  rsaKeyPath: z.string(),
});

const DnsService = Endpoint.extend({
  zone: z.string(),
  /** Records the fixture zone serves (test-fixtures/it/coredns/it.test.zone). */
  records: z.object({
    a: z.object({ name: z.string(), addresses: z.array(z.string()) }),
    aaaa: z.object({ name: z.string(), addresses: z.array(z.string()) }),
    cname: z.object({ name: z.string(), target: z.string() }),
    mx: z.object({
      name: z.string(),
      exchanges: z.array(z.object({ priority: z.number(), exchange: z.string() })),
    }),
    txt: z.object({ name: z.string(), value: z.string() }),
    /** A name in the zone with no records at all (NXDOMAIN). */
    missing: z.string(),
  }),
});

const SnmpService = Endpoint.extend({
  /** UDP port. */
  community: z.string(),
  sysDescr: z.string(),
  v3: z.object({
    user: z.string(),
    /** Security level authPriv. */
    authProtocol: z.literal("sha"),
    authKey: z.string(),
    privProtocol: z.literal("aes"),
    privKey: z.string(),
  }),
});

const MailpitService = z.object({
  host: z.string().min(1),
  smtpPort: Port,
  apiPort: Port,
  /** `http://host:apiPort` - Mailpit REST API (`/api/v1/messages`, ...). */
  apiUrl: z.string(),
  /**
   * The STARTTLS Mailpit (`mailpit-tls`): same API, but SMTP upgrades to TLS
   * with the test-only cert in `test-fixtures/it/mailpit` (CA: `it_test_only_ca.crt`).
   */
  tls: z.object({ smtpPort: Port, apiPort: Port, apiUrl: z.string() }),
});

const GotifyService = Endpoint.extend({
  url: z.string(),
  adminUser: z.string(),
  adminPassword: z.string(),
});

const LdapPerson = z.object({
  dn: z.string(),
  uid: z.string(),
  password: z.string(),
  mail: z.string(),
  cn: z.string(),
});
const LdapGroup = z.object({ dn: z.string(), cn: z.string(), memberDns: z.array(z.string()) });

const LdapService = Endpoint.extend({
  url: z.string(),
  baseDn: z.string(),
  adminDn: z.string(),
  adminPassword: z.string(),
  usersDn: z.string(),
  groupsDn: z.string(),
  users: z.object({ alice: LdapPerson, bob: LdapPerson }),
  groups: z.object({ admins: LdapGroup, operators: LdapGroup }),
});

const MailAccount = z.object({
  /** The login name a client sends. */
  user: z.string(),
  password: z.string(),
  /** The mail address (SMTP recipient / sender). */
  address: z.string(),
});

/**
 * GreenMail: SMTP + POP3 + IMAP plus the implicit-TLS variants (self-signed
 * certificate), one mailbox. Mail sent over SMTP lands in that mailbox.
 */
const GreenmailService = z.object({
  host: z.string().min(1),
  smtpPort: Port,
  pop3Port: Port,
  imapPort: Port,
  smtpsPort: Port,
  imapsPort: Port,
  pop3sPort: Port,
  account: MailAccount,
});

/**
 * Dovecot: IMAP + POP3 that REQUIRE TLS before login (STARTTLS / STLS on the
 * plain ports, or the implicit-TLS ports). Test-only CA:
 * `test-fixtures/it/mailpit/it_test_only_ca.crt`; certificate names
 * `localhost`, `127.0.0.1`. Any username logs in with the shared password.
 */
const DovecotService = z.object({
  host: z.string().min(1),
  imapPort: Port,
  imapsPort: Port,
  pop3Port: Port,
  pop3sPort: Port,
  user: z.string(),
  password: z.string(),
  caPath: z.string(),
});

/** Mosquitto: password listener, anonymous listener and a TLS listener. */
const MosquittoService = z.object({
  host: z.string().min(1),
  /** Password required. */
  port: Port,
  anonymousPort: Port,
  tlsPort: Port,
  user: z.string(),
  password: z.string(),
  caPath: z.string(),
});

/** The directory of `ldap`, with StartTLS on `port` and LDAPS on `ldapsPort`. */
const LdapTlsService = Endpoint.extend({
  ldapsPort: Port,
  baseDn: z.string(),
  adminDn: z.string(),
  adminPassword: z.string(),
  usersDn: z.string(),
});

const KeycloakService = Endpoint.extend({
  /** Management port (health endpoints). */
  managementPort: Port,
  /** `http://host:port` */
  url: z.string(),
  realm: z.string(),
  /** SAML client (SP entity id) imported with the realm. */
  samlClientId: z.string(),
  /** IdP descriptor: `GET` returns the SAML metadata XML. */
  samlDescriptorUrl: z.string(),
  adminUser: z.string(),
  adminPassword: z.string(),
  users: z.object({
    alice: z.object({ username: z.string(), password: z.string(), email: z.string() }),
    bob: z.object({ username: z.string(), password: z.string(), email: z.string() }),
  }),
});

const JenkinsService = Endpoint.extend({
  url: z.string(),
  user: z.string(),
  /** Fixed API token (use as the basic-auth password). */
  apiToken: z.string(),
  password: z.string(),
  freestyleJob: z.string(),
  /** An agent node that is permanently offline. */
  offlineNode: z.string(),
});

const AsteriskUser = z.object({ username: z.string(), password: z.string().optional() });

const AsteriskService = Endpoint.extend({
  /** ARI (HTTP) port: used to download recordings and list active channels. */
  ariPort: Port,
  ariUrl: z.string(),
  ariUser: z.string(),
  ariPassword: z.string(),
  /** RTP range published 1:1 by the compose file. */
  rtpPortMin: Port,
  rtpPortMax: Port,
  /** `alice`: digest auth. `bob`: no auth. `carol`: SIP INFO DTMF. */
  users: z.object({ alice: AsteriskUser, bob: AsteriskUser, carol: AsteriskUser }),
});

const GoAlertService = Endpoint.extend({
  url: z.string(),
  /** Admin with password sign-in (created by the compose bootstrap). */
  adminUser: z.string(),
  adminPassword: z.string(),
});

/** A forward HTTP proxy (squid) that reaches the host as `it-host.test`. */
const ProxyService = Endpoint.extend({
  /** `http://host:port` */
  url: z.string(),
});

const MinioService = Endpoint.extend({
  /** `http://host:port` - the S3 API endpoint. */
  url: z.string(),
  region: z.string(),
  bucket: z.string(),
  accessKeyId: z.string(),
  secretAccessKey: z.string(),
});

export const ItServicesSchema = z.object({
  mysql: MysqlService,
  postgres: PostgresService,
  redis: RedisService,
  ssh: SshService,
  dns: DnsService,
  dnsDrift: Endpoint,
  proxy: ProxyService,
  snmp: SnmpService,
  mailpit: MailpitService,
  gotify: GotifyService,
  ldap: LdapService,
  greenmail: GreenmailService,
  dovecot: DovecotService,
  mosquitto: MosquittoService,
  ldapTls: LdapTlsService,
  keycloak: KeycloakService,
  jenkins: JenkinsService,
  goalert: GoAlertService,
  asterisk: AsteriskService,
  minio: MinioService,
});

export type ItServices = z.infer<typeof ItServicesSchema>;
export type ItServiceName = keyof ItServices;

/** Every service name, in compose order. */
export const IT_SERVICE_NAMES: readonly ItServiceName[] = [
  "mysql",
  "postgres",
  "redis",
  "ssh",
  "dns",
  "dnsDrift",
  "proxy",
  "snmp",
  "mailpit",
  "gotify",
  "ldap",
  "greenmail",
  "dovecot",
  "mosquitto",
  "ldapTls",
  "keycloak",
  "jenkins",
  "goalert",
  "asterisk",
  "minio",
];

type Env = Readonly<Record<string, string | undefined>>;

function envNumber({ env, name, fallback }: { env: Env; name: string; fallback: number }): number {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed)) {
    throw new TypeError(`${name} must be an integer port, got "${raw}"`);
  }
  return parsed;
}

/**
 * Build the registry from an env map (pure; `itServices` is this applied to
 * `process.env`). Exposed so the defaults and overrides are unit-testable.
 */
export function loadItServices({ env }: { env: Env }): ItServices {
  const endpoint = ({ service, port }: { service: string; port: number }) => ({
    host: env[`CHECKSTACK_IT_${service}_HOST`] || "127.0.0.1",
    port: envNumber({ env, name: `CHECKSTACK_IT_${service}_PORT`, fallback: port }),
  });

  const mysql = endpoint({ service: "MYSQL", port: 25_306 });
  const postgres = endpoint({ service: "POSTGRES", port: 25_432 });
  const redis = endpoint({ service: "REDIS", port: 25_379 });
  const ssh = endpoint({ service: "SSH", port: 25_022 });
  const dns = endpoint({ service: "DNS", port: 25_053 });
  const dnsDrift = endpoint({ service: "DNS_DRIFT", port: 25_054 });
  const proxy = endpoint({ service: "PROXY", port: 25_128 });
  const snmp = endpoint({ service: "SNMP", port: 25_161 });
  const gotify = endpoint({ service: "GOTIFY", port: 25_080 });
  const ldap = endpoint({ service: "LDAP", port: 25_389 });
  const ldapTls = endpoint({ service: "LDAP_TLS", port: 25_390 });
  const greenmail = endpoint({ service: "GREENMAIL", port: 25_035 });
  const dovecot = endpoint({ service: "DOVECOT", port: 25_143 });
  const mosquitto = endpoint({ service: "MOSQUITTO", port: 25_883 });
  const portOf = ({ name, fallback }: { name: string; fallback: number }) =>
    envNumber({ env, name: `CHECKSTACK_IT_${name}`, fallback });
  const keycloak = endpoint({ service: "KEYCLOAK", port: 25_081 });
  const jenkins = endpoint({ service: "JENKINS", port: 25_082 });
  const goalert = endpoint({ service: "GOALERT", port: 25_083 });
  const asterisk = endpoint({ service: "ASTERISK", port: 25_060 });
  const minio = endpoint({ service: "MINIO", port: 25_900 });
  const asteriskAriPort = envNumber({ env, name: "CHECKSTACK_IT_ASTERISK_ARI_PORT", fallback: 25_088 });
  const mailpitBase = endpoint({ service: "MAILPIT", port: 25_025 });
  const mailpitApiPort = envNumber({ env, name: "CHECKSTACK_IT_MAILPIT_API_PORT", fallback: 25_026 });
  const mailpitTlsSmtpPort = envNumber({ env, name: "CHECKSTACK_IT_MAILPIT_TLS_PORT", fallback: 25_027 });
  const mailpitTlsApiPort = envNumber({ env, name: "CHECKSTACK_IT_MAILPIT_TLS_API_PORT", fallback: 25_028 });

  const baseDn = "dc=checkstack,dc=test";
  const usersDn = `ou=people,${baseDn}`;
  const groupsDn = `ou=groups,${baseDn}`;
  const aliceDn = `uid=alice,${usersDn}`;
  const bobDn = `uid=bob,${usersDn}`;
  const realm = "checkstack-it";
  const keycloakUrl = `http://${keycloak.host}:${keycloak.port}`;
  const jenkinsToken = "11aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

  return ItServicesSchema.parse({
    mysql: {
      ...mysql,
      user: "ituser",
      password: "it-mysql-pass",
      rootPassword: "it-root-pass",
      database: "checkstack_it",
      url: `mysql://ituser:it-mysql-pass@${mysql.host}:${mysql.port}/checkstack_it`,
    },
    postgres: {
      ...postgres,
      user: "ituser",
      password: "it-postgres-pass",
      database: "checkstack_it",
      url: `postgres://ituser:it-postgres-pass@${postgres.host}:${postgres.port}/checkstack_it`,
    },
    redis: {
      ...redis,
      user: "default",
      password: "it-redis-pass",
      readerUser: "itreader",
      readerPassword: "it-reader-pass",
      url: `redis://default:it-redis-pass@${redis.host}:${redis.port}`,
      readerUrl: `redis://itreader:it-reader-pass@${redis.host}:${redis.port}`,
    },
    ssh: {
      ...ssh,
      passwordUser: "ituser",
      password: "it-ssh-pass",
      keyUser: "ituser",
      keyPath: env.CHECKSTACK_IT_SSH_KEY_PATH || path.join(SSH_FIXTURES, "it_test_only_ed25519"),
      rsaKeyPath:
        env.CHECKSTACK_IT_SSH_RSA_KEY_PATH || path.join(SSH_FIXTURES, "it_test_only_rsa"),
    },
    dns: {
      ...dns,
      zone: "it.test",
      records: {
        a: { name: "host.it.test", addresses: ["10.99.0.10"] },
        aaaa: { name: "host.it.test", addresses: ["fd00:99::10"] },
        cname: { name: "www.it.test", target: "it.test" },
        mx: {
          name: "it.test",
          exchanges: [
            { priority: 10, exchange: "mail.it.test" },
            { priority: 20, exchange: "mail2.it.test" },
          ],
        },
        txt: { name: "txt.it.test", value: "checkstack-it=hello world" },
        missing: "nope.it.test",
      },
    },
    // Same zone as `dns` with a different SOA serial and `drift.it.test` A.
    dnsDrift,
    snmp: {
      ...snmp,
      community: "public",
      sysDescr: "Checkstack IT SNMP agent",
      v3: {
        user: "itv3",
        authProtocol: "sha",
        authKey: "it-auth-pass-123",
        privProtocol: "aes",
        privKey: "it-priv-pass-123",
      },
    },
    mailpit: {
      host: mailpitBase.host,
      smtpPort: mailpitBase.port,
      apiPort: mailpitApiPort,
      apiUrl: `http://${mailpitBase.host}:${mailpitApiPort}`,
      tls: {
        smtpPort: mailpitTlsSmtpPort,
        apiPort: mailpitTlsApiPort,
        apiUrl: `http://${mailpitBase.host}:${mailpitTlsApiPort}`,
      },
    },
    gotify: {
      ...gotify,
      url: `http://${gotify.host}:${gotify.port}`,
      adminUser: "admin",
      adminPassword: "it-gotify-pass",
    },
    ldap: {
      ...ldap,
      url: `ldap://${ldap.host}:${ldap.port}`,
      baseDn,
      adminDn: `cn=admin,${baseDn}`,
      adminPassword: "it-ldap-admin-pass",
      usersDn,
      groupsDn,
      users: {
        alice: {
          dn: aliceDn,
          uid: "alice",
          password: "alice-password",
          mail: "alice@checkstack.test",
          cn: "Alice Admin",
        },
        bob: {
          dn: bobDn,
          uid: "bob",
          password: "bob-password",
          mail: "bob@checkstack.test",
          cn: "Bob Operator",
        },
      },
      groups: {
        admins: { dn: `cn=admins,${groupsDn}`, cn: "admins", memberDns: [aliceDn] },
        operators: {
          dn: `cn=operators,${groupsDn}`,
          cn: "operators",
          memberDns: [aliceDn, bobDn],
        },
      },
    },
    greenmail: {
      host: greenmail.host,
      smtpPort: greenmail.port,
      pop3Port: portOf({ name: "GREENMAIL_POP3_PORT", fallback: 25_036 }),
      imapPort: portOf({ name: "GREENMAIL_IMAP_PORT", fallback: 25_037 }),
      smtpsPort: portOf({ name: "GREENMAIL_SMTPS_PORT", fallback: 25_038 }),
      imapsPort: portOf({ name: "GREENMAIL_IMAPS_PORT", fallback: 25_039 }),
      pop3sPort: portOf({ name: "GREENMAIL_POP3S_PORT", fallback: 25_040 }),
      account: {
        user: "ituser",
        password: "it-mail-pass",
        address: "ituser@it.test",
      },
    },
    dovecot: {
      host: dovecot.host,
      imapPort: dovecot.port,
      imapsPort: portOf({ name: "DOVECOT_IMAPS_PORT", fallback: 25_993 }),
      pop3Port: portOf({ name: "DOVECOT_POP3_PORT", fallback: 25_110 }),
      pop3sPort: portOf({ name: "DOVECOT_POP3S_PORT", fallback: 25_995 }),
      user: "ituser",
      password: "it-dovecot-pass",
      caPath: path.join(REPO_ROOT, "test-fixtures/it/mailpit/it_test_only_ca.crt"),
    },
    mosquitto: {
      host: mosquitto.host,
      port: mosquitto.port,
      anonymousPort: portOf({ name: "MOSQUITTO_ANONYMOUS_PORT", fallback: 25_884 }),
      tlsPort: portOf({ name: "MOSQUITTO_TLS_PORT", fallback: 25_885 }),
      user: "ituser",
      password: "it-mqtt-pass",
      caPath: path.join(REPO_ROOT, "test-fixtures/it/mailpit/it_test_only_ca.crt"),
    },
    ldapTls: {
      ...ldapTls,
      ldapsPort: portOf({ name: "LDAP_TLS_LDAPS_PORT", fallback: 25_636 }),
      baseDn,
      adminDn: `cn=admin,${baseDn}`,
      adminPassword: "it-ldap-admin-pass",
      usersDn,
    },
    keycloak: {
      ...keycloak,
      managementPort: envNumber({
        env,
        name: "CHECKSTACK_IT_KEYCLOAK_MANAGEMENT_PORT",
        fallback: 25_090,
      }),
      url: keycloakUrl,
      realm,
      samlClientId: "checkstack-it-sp",
      samlDescriptorUrl: `${keycloakUrl}/realms/${realm}/protocol/saml/descriptor`,
      adminUser: "admin",
      adminPassword: "it-keycloak-admin-pass",
      users: {
        alice: { username: "alice", password: "alice-password", email: "alice@checkstack.test" },
        bob: { username: "bob", password: "bob-password", email: "bob@checkstack.test" },
      },
    },
    proxy: {
      ...proxy,
      url: `http://${proxy.host}:${proxy.port}`,
    },
    jenkins: {
      ...jenkins,
      url: `http://${jenkins.host}:${jenkins.port}`,
      user: "admin",
      apiToken: jenkinsToken,
      password: "it-admin-password",
      freestyleJob: "it-freestyle",
      offlineNode: "it-offline-agent",
    },
    goalert: {
      ...goalert,
      url: `http://${goalert.host}:${goalert.port}`,
      adminUser: "admin",
      adminPassword: "it-goalert-admin-pass",
    },
    minio: {
      ...minio,
      url: `http://${minio.host}:${minio.port}`,
      region: "us-east-1",
      bucket: "checkstack-it",
      accessKeyId: "it-minio-access",
      secretAccessKey: "it-minio-secret-key",
    },
    asterisk: {
      ...asterisk,
      ariPort: asteriskAriPort,
      ariUrl: `http://${asterisk.host}:${asteriskAriPort}`,
      ariUser: "ituser",
      ariPassword: "it-asterisk-pass",
      rtpPortMin: 25_100,
      rtpPortMax: 25_119,
      users: {
        alice: { username: "alice", password: "alice-pass" },
        bob: { username: "bob" },
        carol: { username: "carol" },
      },
    },
  });
}

/** The registry for this process, read from `process.env` once at import. */
export const itServices: ItServices = loadItServices({ env: process.env });

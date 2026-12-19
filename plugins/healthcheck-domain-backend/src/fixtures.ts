/** An abridged real-shaped RDAP domain object (Verisign .com style). */
export const rdapExampleCom = {
  objectClassName: "domain",
  ldhName: "EXAMPLE.COM",
  status: ["client transfer prohibited", "client delete prohibited"],
  events: [
    { eventAction: "registration", eventDate: "1995-08-14T04:00:00Z" },
    { eventAction: "expiration", eventDate: "2030-08-13T04:00:00Z" },
    { eventAction: "last changed", eventDate: "2024-08-14T07:01:34Z" },
  ],
  nameservers: [
    { objectClassName: "nameserver", ldhName: "B.IANA-SERVERS.NET" },
    { objectClassName: "nameserver", ldhName: "A.IANA-SERVERS.NET" },
  ],
  entities: [
    { objectClassName: "entity", roles: ["abuse"], vcardArray: ["vcard", [["fn", {}, "text", "Abuse"]]] },
    {
      objectClassName: "entity",
      roles: ["registrar"],
      publicIds: [{ type: "IANA Registrar ID", identifier: "376" }],
      vcardArray: ["vcard", [["version", {}, "text", "4.0"], ["fn", {}, "text", "RESERVED-Internet Assigned Numbers Authority"]]],
    },
  ],
};

export const iananBootstrap = {
  version: "1.0",
  services: [
    [["com", "net"], ["https://rdap.verisign.com/com/v1/"]],
    [["test"], ["http://rdap.invalid/", "https://rdap.invalid/"]],
  ],
};

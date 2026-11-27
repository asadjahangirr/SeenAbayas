// Test-only provider simulator. Never imported by the application or deployed.
import http from "node:http";
import { createHmac, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
const db = new PGlite();
export { db, serial };
const owner = "10000000-0000-4000-8000-000000000010";
const factor = "10000000-0000-4000-8000-000000000020";
const challenge = "10000000-0000-4000-8000-000000000021";
const url = "http://127.0.0.1:3106";
await db.exec(
  `create role anon nologin;create role authenticated nologin;create role service_role nologin;create schema auth;create table auth.users(id uuid primary key,email text unique,email_confirmed_at timestamptz);create function auth.uid() returns uuid language sql stable as $$ select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid $$;create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}') $$;create schema storage;create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,metadata jsonb);alter table storage.objects enable row level security;grant usage on schema storage to anon,authenticated;grant select,insert,delete on storage.objects to anon,authenticated;`,
);
for (const file of [
  "20261018000100_catalog.sql",
  "20261018000200_bag_availability.sql",
  "20261019000100_admin.sql",
  "20261019000200_admin_media.sql",
  "20261019000300_storefront_sync.sql",
  "20261019000400_product_delete.sql",
  "20261019000500_product_visibility.sql",
  "20261020000100_payments.sql",
  "20261020000200_order_records.sql",
  "20261020000300_stock_management.sql",
  "20261021000100_live_payments.sql",
  "20261021000200_order_emails.sql",
  "20261021000300_contact_inbox.sql",
  "20261022000100_shipping_quotes.sql",
  "20261023000100_shipping_read_compatibility.sql",
  "20261023000300_multi_parcel_shipping.sql",
  "20261023000400_checkout_coupons.sql",
  "20261023000200_admin_workspace.sql",
  "20261023000500_admin_permissions.sql",
  "20261127000100_product_discounts.sql",
])
  await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'owner@example.test',now())", [owner]);
await db.query(
  "insert into seen_private.admin_members(user_id,role) values($1,'owner')",
  [owner],
);
await db.query("insert into seen_private.admin_primary_account(user_id) values($1)",[owner]);
const user = {
  id: owner,
  aud: "authenticated",
  role: "authenticated",
  email: "owner@example.test",
  email_confirmed_at: new Date().toISOString(),
  app_metadata: { provider: "email", providers: ["email"] },
  user_metadata: {},
  created_at: new Date().toISOString(),
  factors: [
    {
      id: factor,
      factor_type: "totp",
      status: "verified",
      friendly_name: "Test authenticator",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ],
};
const accountUsers = new Map([[owner, { user, password:"Test-password-only-123" }]]);
const refreshSessions = new Map();
const recoveryLinks = new Map();
const accountEmails = [];
function session(aal = "aal1", userId = owner, sessionId = randomUUID()) {
  const now = Math.floor(Date.now() / 1000), current = accountUsers.get(userId).user;
  const part = value => Buffer.from(JSON.stringify(value)).toString("base64url");
  const unsigned = `${part({alg:"HS256",typ:"JWT"})}.${part({iss:`${url}/auth/v1`,sub:userId,aud:"authenticated",role:"authenticated",aal,iat:now,exp:now+3600,session_id:sessionId})}`;
  const refresh = `test-refresh-${randomUUID()}`;
  refreshSessions.set(refresh,{aal,userId,sessionId});
  return {access_token:`${unsigned}.${createHmac("sha256","TEST-ONLY-NOT-A-PRODUCTION-SECRET").update(unsigned).digest("base64url")}`,token_type:"bearer",expires_in:3600,expires_at:now+3600,refresh_token:refresh,user:current};
}
const knownTokens = new Map();
function mint(aal, userId = owner, sessionId) {
  const value = session(aal,userId,sessionId);
  knownTokens.set(value.access_token,{aal,userId});return value;
}
let queue = Promise.resolve();
function serial(fn) {
  const next = queue.then(fn);
  queue = next.catch(() => {});
  return next;
}
const rpc = {
  submit_contact_enquiry: ["request_id", "message", "network_hash", "sender_hash"],
  admin_access: [],
  admin_account_lookup:["identifier"],admin_account_attempt:["identity_hash","network_hash","action"],
  admin_account_set_permissions:["target","permissions","enabled","expected_version"],
  admin_account_register_permissions:["operator_id","user_id","username","display_name","permissions"],
  admin_account_team:[],admin_account_register:["operator_id","user_id","username","display_name","member_role"],
  admin_account_email_request:["user_id","email","token_hash"],admin_account_claim_email:["token_hash"],
  admin_snapshot: [],
  admin_shipping_health: [],
  get_site_document: [],
  get_storefront_state: [],
  get_storefront_catalog_v2: [],
  get_storefront_catalog_v3: [],
  admin_save_site: ["document", "expected_version", "publish"],
  admin_restore_site: ["target_version", "expected_version"],
  admin_save_product: ["product", "expected_updated_at"],
  admin_save_product_v2: ["product", "expected_updated_at"],
  admin_delete_product: ["product_id", "expected_updated_at"],
  admin_bulk_products: ["ids", "operation", "quantity"],
  admin_save_record: ["record_kind", "record_id", "data", "expected_version"],
  admin_delete_record: ["record_id", "expected_version"],
  is_published_seen_media: ["object_name"],
  check_bag_availability: ["requested_lines"],
  payment_health: [],
  get_shipping_settings: [],
  checkout_coupon_attempt:["network_hash"],checkout_coupon_quote:["code","subtotal_pence","payment_mode"],
  payment_prepare_order_v4:["request_id","owner_hash","request_hash","details","requested_lines","shipping_method","expected_delivery","return_origin","payment_mode","quoted_delivery","expected_shipping","expected_commerce","coupon_code","expected_coupon"],
  shipping_quote_attempt: ["owner_hash", "network_hash"],
  shipping_health: [],
  payment_get_order: ["order_id", "owner_hash"],
  payment_get_request: ["request_id", "owner_hash", "request_hash"],
  payment_prepare_order: [
    "request_id",
    "owner_hash",
    "request_hash",
    "details",
    "requested_lines",
    "shipping_method",
    "expected_delivery",
    "return_origin",
  ],
  payment_prepare_order_v2: ["request_id","owner_hash","request_hash","details","requested_lines","shipping_method","expected_delivery","return_origin","payment_mode"],
  payment_prepare_order_v3: ["request_id","owner_hash","request_hash","details","requested_lines","shipping_method","expected_delivery","return_origin","payment_mode","quoted_delivery","expected_shipping","expected_commerce"],
  payment_apply_session: ["order_id", "event_id", "event_type", "session"],
  payment_pending_orders: ["batch_size"],
  payment_release_orphan: ["order_id"],
  order_email_claim: ["target_order", "batch_size", "payment_mode"],
  order_email_freeze: ["email_id", "claim", "message"],
  order_email_finish: ["email_id", "claim", "outcome", "provider_id"],
  order_email_status: ["target_order"],
};
let recoveryIssued = false;
let loginPassword = "Test-password-only-123";
async function reset(enroll = false) {
  loginPassword = "Test-password-only-123";
  for(const key of accountUsers.keys())if(key!==owner)accountUsers.delete(key);
  accountUsers.set(owner,{user,password:loginPassword});user.email="owner@example.test";
  accountEmails.length=0;recoveryLinks.clear();refreshSessions.clear();
  user.factors = enroll
    ? []
    : [
        {
          id: factor,
          factor_type: "totp",
          status: "verified",
          friendly_name: "Test authenticator",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];
  knownTokens.clear();
  recoveryIssued = false;
  uploads.clear();
  uploadNames.clear();
  await db.exec(
    "reset role;delete from seen_private.admin_email_requests;delete from seen_private.admin_auth_attempts;delete from seen_private.admin_profiles;delete from seen_private.admin_members where user_id<>'10000000-0000-4000-8000-000000000010';delete from auth.users where id<>'10000000-0000-4000-8000-000000000010';update auth.users set email='owner@example.test',email_confirmed_at=now();update seen_private.admin_members set role='owner',active=true;delete from seen_private.shipping_quote_attempts;delete from seen_private.contact_receipts;delete from seen_private.order_emails;delete from seen_private.checkout_stock_events;delete from seen_private.stripe_event_receipts;delete from seen_private.checkout_coupon_uses;delete from seen_private.checkout_coupon_attempts;delete from seen_private.checkout_items;delete from seen_private.checkout_orders;delete from seen_private.admin_records;delete from seen_private.admin_audit;delete from seen_private.site_history;update seen_private.site_documents set version=0,draft='{}',published=null,published_at=null;delete from seen_private.inventory;delete from public.product_variants;delete from public.products;delete from storage.objects;",
  );
  await db.query("select set_config('request.jwt.claims',$1,false)", [
    JSON.stringify({ sub: owner, aal: "aal2" }),
  ]);
  await db.exec("insert into seen_private.admin_records(kind,payload) values('coupon','{\"code\":\"FREEDEL\",\"type\":\"free_delivery\",\"value\":0,\"min_subtotal_pence\":0,\"active\":true,\"expires_at\":null,\"usage_limit\":null}')");
  const media = JSON.parse(
    await readFile("src/data/media.generated.json", "utf8"),
  );
  const demo = JSON.parse(
    await readFile("src/data/development-catalog.json", "utf8"),
  );
  for (const [i, p] of demo.products.entries()) {
    await db.query("select public.admin_save_product($1,null)", [
      {
        design_reference: p.designReference,
        name: p.name,
        description: "Test-only abaya description.",
        price_pence: p.pricePence,
        cost_pence: null,
        status: i === 0 ? "published" : "draft",
        details_confirmed: i === 0,
        sort_order: i,
        photos: media.pieces.find((ph) => ph.id === p.designReference).photos,
        category: "",
        tone: i === 0 ? "Burgundy" : "Black",
        variants: [
          { size_label: "54", sku: `TEST-${i}`, active: true, on_hand: 5 },
        ],
      },
    ]);
  }
  await db.query(
    "insert into seen_private.admin_records(kind,payload) values('message',$1),('order',$2)",
    [
      {
        name: "Test Customer",
        email: "customer@example.test",
        phone: "07700900123",
        message: "Could you help with sizing, please?",
        read: false,
        archived: false,
        notes: "",
      },
      {
        order_number: "TEST-1001",
        name: "Test Customer",
        email: "customer@example.test",
        total_pence: 7500,
        payment_status: "paid",
        status: "confirmed",
        tracking: "",
        notes: "",
      },
    ],
  );
}
const uploads = new Map();
const uploadNames = new Map();
await reset();
const server = http.createServer(async (req, res) => {
  const pathname = new URL(req.url, url).pathname;
  const send = (body, status = 200, headers = {}) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "http://127.0.0.1:3107",
      "Access-Control-Allow-Headers":
        "authorization,apikey,content-type,x-client-info,x-upsert,cache-control,x-metadata",
      "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,OPTIONS",
      ...headers,
    });
    res.end(JSON.stringify(body));
  };
  if (req.method === "OPTIONS") {
    send({});
    return;
  }
  try {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks);
    let body = {};
    if (req.headers["content-type"]?.includes("application/json"))
      body = JSON.parse(raw.toString() || "{}");
    const bearer = req.headers.authorization?.replace(/^Bearer /, "");
    const identity = knownTokens.get(bearer);
    const aal = identity?.aal;
    const currentUserId = identity?.userId;
    const currentUser = currentUserId ? accountUsers.get(currentUserId)?.user : null;
    const serviceKey = bearer === "sb_secret_SEEN_LOCAL_FIXTURE_ONLY";
    if (pathname === "/__test/reset") {
      await serial(() =>
        reset(new URL(req.url, url).searchParams.has("enroll")),
      );
      send({ ok: true });
      return;
    }
    if (pathname === "/auth/v1/recover") {
      recoveryIssued = body.email === "owner@example.test";
      send({});
      return;
    }
    if (pathname === "/__test/account-emails") {send(accountEmails);return;}
    if (pathname === "/__test/account-email" && req.method === "POST") {
      if(req.headers.authorization!=="Bearer re_SEEN_ACCOUNT_FIXTURE_ONLY"){send({},401);return;}
      accountEmails.push(body);send({id:randomUUID()});return;
    }
    if(pathname.startsWith("/auth/v1/admin/")){
      if(!serviceKey){send({},403);return;}
      if(pathname==="/auth/v1/admin/generate_link"){
        const found=[...accountUsers].find(([,value])=>value.user.email===body.email);
        if(!found){send({},404);return;}
        const token=randomUUID().replaceAll("-","")+randomUUID().replaceAll("-","");recoveryLinks.set(token,found[0]);
        send({...found[1].user,hashed_token:token,email_otp:"123456",verification_type:"recovery",action_link:"http://127.0.0.1:3107/admin/recover",redirect_to:"http://127.0.0.1:3107/admin/recover"});return;
      }
      if(pathname==="/auth/v1/admin/users"&&req.method==="POST"){
        const id=randomUUID(),value={...user,id,email:body.email,user_metadata:body.user_metadata||{},factors:[]};
        accountUsers.set(id,{user:value,password:body.password});
        await serial(()=>db.query("insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())",[id,body.email]));send(value);return;
      }
      const match=pathname.match(/^\/auth\/v1\/admin\/users\/([^/]+)(?:\/factors(?:\/([^/]+))?)?$/);
      if(match){const value=accountUsers.get(match[1]);if(!value){send({},404);return;}
        if(pathname.includes("/factors")){if(req.method==="DELETE")value.user.factors=value.user.factors.filter(item=>item.id!==match[2]);send(req.method==="GET"?value.user.factors:{});return;}
        if(req.method==="DELETE"){accountUsers.delete(match[1]);await serial(()=>db.query("delete from auth.users where id=$1",[match[1]]));send({});return;}
        if(req.method==="PUT"&&body.email){value.user.email=body.email;await serial(()=>db.query("update auth.users set email=$1,email_confirmed_at=now() where id=$2",[body.email,match[1]]));}
        send(value.user);return;
      }
      send({},404);return;
    }
    if(pathname==="/auth/v1/verify"){
      const id=recoveryLinks.get(body.token_hash);
      if(!id||body.type!=="recovery"){send({message:"Invalid recovery"},400);return;}
      recoveryLinks.delete(body.token_hash);send(mint("aal1",id));return;
    }
    if (pathname === "/auth/v1/token") {
      if(body.refresh_token){const value=refreshSessions.get(body.refresh_token);if(!value){send({message:"Invalid refresh token"},401);return;}send(mint(value.aal,value.userId,value.sessionId));return;}
      const found=[...accountUsers].find(([,value])=>value.user.email===body.email&&value.password===body.password);
      if(!found){send({error:"invalid_grant",error_description:"Invalid credentials"},400);return;}
      send(mint("aal1",found[0]));return;
    }
    if (pathname === "/auth/v1/user") {
      if(!currentUser){send({message:"Invalid token"},401);return;}
      if(req.method==="PUT"){
        if(currentUser.factors.some(item=>item.status==="verified")&&aal!=="aal2"){send({message:"MFA still enrolled"},403);return;}
        if(body.password){if(body.password.length<14){send({},400);return;}accountUsers.get(currentUserId).password=body.password;}
      }
      send(currentUser);return;
    }
    if (pathname === "/auth/v1/logout") {
      for(const [key,value]of knownTokens)if(value.userId===currentUserId)knownTokens.delete(key);
      for(const [key,value]of refreshSessions)if(value.userId===currentUserId)refreshSessions.delete(key);
      send({});return;
    }
    if (pathname === "/auth/v1/factors" && req.method === "POST") {
      if (!aal) {
        send({}, 401);
        return;
      }
      user.factors = [
        {
          id: factor,
          factor_type: "totp",
          status: "unverified",
          friendly_name: "Test authenticator",
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        },
      ];
      send({
        id: factor,
        type: "totp",
        totp: {
          qr_code:
            '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="white"/><text x="10" y="90">TEST QR ONLY</text></svg>',
          secret: "TESTONLYNOTAPRODUCTIONSECRET",
          uri: "otpauth://totp/Test?secret=TESTONLY",
        },
      });
      return;
    }
    if (pathname === `/auth/v1/factors/${factor}/challenge`) {
      if (!aal) {
        send({}, 401);
        return;
      }
      send({
        id: challenge,
        type: "totp",
        expires_at: Math.floor(Date.now() / 1000) + 300,
      });
      return;
    }
    if (pathname === `/auth/v1/factors/${factor}/verify`) {
      if (!aal || body.code !== "123456") {
        send({ message: "Invalid code" }, 400);
        return;
      }
      user.factors = user.factors.map((f) => ({ ...f, status: "verified" }));
      send(mint("aal2"));
      return;
    }
    if (pathname.startsWith("/rest/v1/rpc/")) {
      const name = pathname.split("/").pop();
      if (!(name in rpc)) {
        send({ code: "42883", message: "Unknown function" }, 404);
        return;
      }
      const result = await serial(async () => {
        await db.exec("begin");
        try {
          await db.query("select set_config('request.jwt.claims',$1,true)", [
            JSON.stringify(aal ? { sub: currentUserId, aal } : {}),
          ]);
          const service =
            (name.startsWith("checkout_coupon_") || name.startsWith("payment_") || name.startsWith("order_email_") || name.startsWith("shipping_") || name === "get_shipping_settings" || name === "submit_contact_enquiry" || (name.startsWith("admin_account_") && name !== "admin_account_team" && name !== "admin_account_set_permissions")) &&
            bearer === "sb_secret_SEEN_LOCAL_FIXTURE_ONLY";
          await db.exec(
            `set local role ${service ? "service_role" : aal ? "authenticated" : "anon"}`,
          );
          const args = rpc[name].map((k) =>
            k === "requested_lines"
              ? JSON.stringify(body[k])
              : (body[k] ?? null),
          );
          const tabular = name === "check_bag_availability";
          const result = await db.query(
            `select ${tabular ? "* from " : ""}public.${name}(${args.map((_, i) => "$" + (i + 1)).join(",")})${tabular ? "" : " result"}`,
            args,
          );
          await db.exec("commit");
          return tabular ? result.rows : result.rows[0]?.result;
        } catch (e) {
          await db.exec("rollback");
          throw e;
        }
      });
      send(result);
      return;
    }
    if (pathname === "/storage/v1/object/list/seen-media") {
      if (!aal) {
        send({}, 403);
        return;
      }
      send(
        [...uploads].map(([name, buffer]) => ({
          id: name,
          name,
          created_at: new Date().toISOString(),
          metadata: { size: buffer.length },
          user_metadata: { originalName: uploadNames.get(name) },
        })),
      );
      return;
    }
    if (pathname.startsWith("/storage/v1/object/upload/sign/seen-media/")) {
      if (req.method === "POST") {
        if (!aal) {
          send({}, 403);
          return;
        }
        send({
          url: `/object/upload/sign/seen-media/${pathname.split("/").pop()}?token=test-upload`,
        });
        return;
      }
      const name = pathname.split("/").pop();
      if (req.method === "PUT") {
        uploads.set(name, raw);
        uploadNames.set(
          name,
          req.headers["x-metadata"]
            ? JSON.parse(
                Buffer.from(
                  String(req.headers["x-metadata"]),
                  "base64",
                ).toString(),
              ).originalName
            : name,
        );
        await serial(() =>
          db.query(
            "insert into storage.objects(bucket_id,name) values('seen-media',$1)",
            [name],
          ),
        );
        send({ Key: `seen-media/${name}` });
        return;
      }
    }
    if (pathname.startsWith("/storage/v1/object/sign/seen-media/")) {
      const name = pathname.split("/").pop();
      if (req.method === "POST") {
        const pub = await serial(() =>
          db.query("select public.is_published_seen_media($1) ok", [name]),
        );
        if (!aal && !pub.rows[0].ok) {
          send({}, 403);
          return;
        }
        send({ signedURL: `/object/sign/seen-media/${name}?token=test-read` });
        return;
      }
      const buffer = uploads.get(name);
      if (!buffer) {
        send({}, 404);
        return;
      }
      res.writeHead(200, {
        "Content-Type": name.endsWith("mp4") ? "video/mp4" : "image/webp",
        "Content-Length": buffer.length,
      });
      res.end(buffer);
      return;
    }
    send({ message: "Not found" }, 404);
  } catch (e) {
    send(
      {
        code: e.code || "TEST_ERROR",
        // PostgREST preserves custom PostgreSQL exception messages. Simulate
        // those business-rule errors so the UI can exercise actionable copy.
        message: e.code === "P0001" ? e.message : "Fixture request failed",
      },
      400,
    );
  }
});
server.listen(3106, "127.0.0.1", () =>
  process.stdout.write("Admin test provider ready on 3106\n"),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(() => void db.close().then(() => process.exit(0))),
  );

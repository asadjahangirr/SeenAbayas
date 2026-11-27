-- A product keeps its regular price. All checkout paths use the generated selling price.
begin;

alter table public.products
  add column if not exists discount_percent numeric not null default 0
    check (discount_percent between 0 and 99.99 and discount_percent = round(discount_percent, 2)),
  add column if not exists selling_price_pence integer generated always as
    (round(price_pence * (100 - discount_percent) / 100)::integer) stored;

alter table public.products drop constraint if exists products_valid_sale_price;
alter table public.products add constraint products_valid_sale_price check (
  discount_percent = 0 or
  (price_pence is not null and selling_price_pence between 1 and price_pence - 1)
);

create or replace function seen_private.permission_base_admin_save_product(product jsonb, expected_updated_at timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare pid uuid; item jsonb; vid uuid; current_product public.products; position_value integer:=0;
begin
  perform seen_private.require_admin();
  if jsonb_typeof(product)<>'object' or jsonb_array_length(product->'variants') not between 1 and 50 then raise exception 'Invalid product'; end if;
  if coalesce(product->>'category','')<>'' and not exists(select 1 from seen_private.admin_records where kind='category' and payload->>'slug'=product->>'category') then raise exception 'Choose an existing category'; end if;
  pid:=coalesce(nullif(product->>'id','')::uuid,gen_random_uuid());
  select * into current_product from public.products where id=pid for update;
  if current_product.id is not null and current_product.updated_at is distinct from expected_updated_at then raise exception 'Product changed. Reload before saving.' using errcode='40001'; end if;
  insert into public.products(id,design_reference,name,description,price_pence,status,details_confirmed,sort_order,photos,category,tone,cost_pence,discount_percent)
  values(pid,product->>'design_reference',nullif(product->>'name',''),nullif(product->>'description',''),(product->>'price_pence')::integer,product->>'status',(product->>'details_confirmed')::boolean,(product->>'sort_order')::integer,product->'photos',product->>'category',product->>'tone',(product->>'cost_pence')::integer,
    coalesce((product->>'discount_percent')::numeric,current_product.discount_percent,0))
  on conflict(id) do update set design_reference=excluded.design_reference,name=excluded.name,description=excluded.description,price_pence=excluded.price_pence,status=excluded.status,details_confirmed=excluded.details_confirmed,sort_order=excluded.sort_order,photos=excluded.photos,category=excluded.category,tone=excluded.tone,cost_pence=excluded.cost_pence,discount_percent=excluded.discount_percent;
  update public.product_variants set active=false where product_id=pid;
  for item in select * from jsonb_array_elements(product->'variants') loop
    vid:=coalesce(nullif(item->>'id','')::uuid,gen_random_uuid());
    if exists(select 1 from public.product_variants where id=vid and product_id<>pid) then raise exception 'Invalid variant'; end if;
    insert into public.product_variants(id,product_id,size_label,sku,active,sort_order) values(vid,pid,item->>'size_label',nullif(item->>'sku',''),(item->>'active')::boolean,position_value)
    on conflict(id) do update set size_label=excluded.size_label,sku=excluded.sku,active=excluded.active,sort_order=excluded.sort_order;
    insert into seen_private.inventory(variant_id,on_hand) values(vid,(item->>'on_hand')::integer) on conflict(variant_id) do update set on_hand=excluded.on_hand;
    position_value:=position_value+1;
  end loop;
  if product->>'status'='published' and jsonb_array_length(product->'photos')=0 then raise exception 'Published products need photography'; end if;
  perform seen_private.audit('save','product',pid::text);
  return pid;
end $$;

-- The new signature name lets the app detect whether discount writes are installed.
-- The existing public function enforces the products permission and version check.
create or replace function public.admin_save_product_v2(product jsonb, expected_updated_at timestamptz default null)
returns uuid language sql set search_path = '' as $$
  select public.admin_save_product(product, expected_updated_at);
$$;
revoke all on function public.admin_save_product_v2(jsonb,timestamptz) from public,anon,service_role;
grant execute on function public.admin_save_product_v2(jsonb,timestamptz) to authenticated;

create or replace function public.get_storefront_catalog()
returns table (product_id uuid, design_reference text, name text, description text, price_pence integer, currency text, variants jsonb)
language sql stable security definer set search_path = '' as $$
  select p.id, p.design_reference, p.name, p.description, p.selling_price_pence, p.currency,
    (
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'size_label', v.size_label, 'available', (i.on_hand - i.reserved > 0)
      ) order by v.sort_order, v.id)
      from public.product_variants v
      join seen_private.inventory i on i.variant_id = v.id
      where v.product_id = p.id and v.active
    )
  from public.products p
  where p.status = 'published' and p.details_confirmed
    and p.name is not null and p.description is not null and p.price_pence is not null
    and exists (select 1 from public.product_variants v join seen_private.inventory i on i.variant_id = v.id where v.product_id = p.id and v.active)
    and not exists (select 1 from public.product_variants v left join seen_private.inventory i on i.variant_id = v.id where v.product_id = p.id and v.active and i.variant_id is null)
  order by p.sort_order, p.id;
$$;

create or replace function public.get_storefront_catalog_v3()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(case when p.discount_percent = 0 then c.product else
    c.product || jsonb_build_object('sale', jsonb_build_object(
      'regular_price_pence', p.price_pence, 'discount_percent', p.discount_percent
    )) end order by c.position), '[]'::jsonb)
  from jsonb_array_elements(public.get_storefront_catalog_v2()) with ordinality as c(product, position)
  join public.products p on p.id = (c.product->>'product_id')::uuid;
$$;
revoke all on function public.get_storefront_catalog_v3() from public;
grant execute on function public.get_storefront_catalog_v3() to anon,authenticated;

-- Keep each checkout function's delivery, coupon, locking and order logic intact.
-- The four price reads are the quote check, subtotal, item snapshot and item insert.
do $$
declare
  signature regprocedure;
  definition text;
  base_price_reads integer;
  sale_price_reads integer;
begin
  foreach signature in array array[
    'public.payment_prepare_order(uuid,text,text,jsonb,jsonb,text,bigint,text)'::regprocedure,
    'public.payment_prepare_order_v2(uuid,text,text,jsonb,jsonb,text,bigint,text,text)'::regprocedure,
    'public.payment_prepare_order_v3(uuid,text,text,jsonb,jsonb,text,bigint,text,text,jsonb,jsonb,jsonb)'::regprocedure,
    'public.payment_prepare_order_v4(uuid,text,text,jsonb,jsonb,text,bigint,text,text,jsonb,jsonb,jsonb,text,jsonb)'::regprocedure
  ] loop
    definition := pg_get_functiondef(signature);
    base_price_reads := (length(definition) - length(replace(definition, 'p.price_pence', ''))) / length('p.price_pence');
    sale_price_reads := (length(definition) - length(replace(definition, 'p.selling_price_pence', ''))) / length('p.selling_price_pence');
    if base_price_reads = 4 and sale_price_reads = 0 then
      execute replace(definition, 'p.price_pence', 'p.selling_price_pence');
    elsif base_price_reads <> 0 or sale_price_reads <> 4 then
      raise exception 'Unexpected checkout pricing definition for %', signature;
    end if;
  end loop;
end $$;

commit;

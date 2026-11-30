begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;
select plan(6);
select ok(exists(select 1 from pg_extension where extname = 'postgis'), 'PostGIS is installed');
select has_table('public', 'datasets', 'Dataset metadata exists');
select ok((select relrowsecurity from pg_class where oid = 'public.datasets'::regclass), 'RLS is enabled');
select ok(not has_table_privilege('anon', 'public.datasets', 'SELECT'), 'Anonymous access is denied');
select ok(not has_table_privilege('authenticated', 'public.datasets', 'SELECT'), 'Authenticated access requires a future policy');
select throws_ok(
  $$insert into public.datasets (name, data_kind, source, license) values ('demo', 'synthetic', 'generator', 'CC0-1.0')$$,
  '23514', null, 'Synthetic data requires a generation method'
);
select * from finish();
rollback;

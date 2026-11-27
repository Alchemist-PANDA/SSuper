-- Safe cleanup script for 29 staging test businesses
-- Preserves the 10 Canonical Commercial Businesses:
-- 1. biz_d907a6694e9a4672 (prod-realty-0696)
-- 2. biz_ca509505dd43415f (prod-dental-0696)
-- 3. biz_a1e6f224f65749ed (prod-saas-0696)
-- 4. biz_418b93b92a6243e7 (prod-solar-0696)
-- 5. biz_91f0c671d0594004 (prod-legal-0696)
-- 6. biz_cf1ff7cb99184620 (prod-fitness-0696)
-- 7. biz_5339bc989cec42e1 (prod-automotive-0696)
-- 8. biz_c6dc0d6665f64d64 (prod-ecommerce-0696)
-- 9. biz_e437b2bfa06a488c (prod-finance-0696)
-- 10. biz_1e9ee0a81420425f (prod-hospitality-0696)

DELETE FROM audit_logs WHERE business_id NOT IN (
  'biz_d907a6694e9a4672', 'biz_ca509505dd43415f', 'biz_a1e6f224f65749ed',
  'biz_418b93b92a6243e7', 'biz_91f0c671d0594004', 'biz_cf1ff7cb99184620',
  'biz_5339bc989cec42e1', 'biz_c6dc0d6665f64d64', 'biz_e437b2bfa06a488c',
  'biz_1e9ee0a81420425f'
) AND business_id IS NOT NULL;

DELETE FROM business_config_versions WHERE business_id NOT IN (
  'biz_d907a6694e9a4672', 'biz_ca509505dd43415f', 'biz_a1e6f224f65749ed',
  'biz_418b93b92a6243e7', 'biz_91f0c671d0594004', 'biz_cf1ff7cb99184620',
  'biz_5339bc989cec42e1', 'biz_c6dc0d6665f64d64', 'biz_e437b2bfa06a488c',
  'biz_1e9ee0a81420425f'
);

DELETE FROM business_configs WHERE business_id NOT IN (
  'biz_d907a6694e9a4672', 'biz_ca509505dd43415f', 'biz_a1e6f224f65749ed',
  'biz_418b93b92a6243e7', 'biz_91f0c671d0594004', 'biz_cf1ff7cb99184620',
  'biz_5339bc989cec42e1', 'biz_c6dc0d6665f64d64', 'biz_e437b2bfa06a488c',
  'biz_1e9ee0a81420425f'
);

DELETE FROM businesses WHERE id NOT IN (
  'biz_d907a6694e9a4672', 'biz_ca509505dd43415f', 'biz_a1e6f224f65749ed',
  'biz_418b93b92a6243e7', 'biz_91f0c671d0594004', 'biz_cf1ff7cb99184620',
  'biz_5339bc989cec42e1', 'biz_c6dc0d6665f64d64', 'biz_e437b2bfa06a488c',
  'biz_1e9ee0a81420425f'
);

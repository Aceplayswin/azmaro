-- Social media links moved from the "support" settings group to their own
-- "social" group (admin → System → Logo & social links). Carry over an
-- Instagram link that was already saved under support contacts.

INSERT IGNORE INTO `settings` (`key`, `value`, `updatedBy`)
SELECT 'social', JSON_OBJECT('instagramUrl', JSON_UNQUOTE(JSON_EXTRACT(`value`, '$.instagramUrl'))), `updatedBy`
FROM `settings`
WHERE `key` = 'support' AND JSON_TYPE(JSON_EXTRACT(`value`, '$.instagramUrl')) = 'STRING';

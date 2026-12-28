ALTER TABLE `swimmers` ADD `created_by` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `swimmers` ADD `deleted_at` text;--> statement-breakpoint
-- Only a unique creation event proves ownership. updated_by may be another coach.
UPDATE swimmers
SET created_by = creators.author,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM (
  SELECT entity_id, min(user_id) AS author
  FROM audit_log
  WHERE entity = 'swimmer' AND action = 'swimmer.create'
  GROUP BY entity_id
  HAVING count(*) = 1
) AS creators
WHERE swimmers.id = creators.entity_id;

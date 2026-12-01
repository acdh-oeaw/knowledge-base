INSERT INTO "person_role_types" ("type")
VALUES
	('institutional_representative'),
	('institutional_representative_deputy')
ON CONFLICT DO NOTHING;--> statement-breakpoint

INSERT INTO "person_role_types_to_organisational_unit_types" ("role_type_id", "unit_type_id")
SELECT rt.id, ut.id
FROM "person_role_types" rt
CROSS JOIN "organisational_unit_types" ut
WHERE rt.type IN ('institutional_representative', 'institutional_representative_deputy')
	AND ut.type = 'national_consortium'
ON CONFLICT DO NOTHING;

-- Additive and non-destructive: links a school room to the numeric room id of the Skyroom account (NULL = not linked, the manual link keeps working).
ALTER TABLE `online_rooms` ADD COLUMN `skyroom_room_id` INTEGER NULL;
CREATE INDEX `online_rooms_skyroom_room_id_idx` ON `online_rooms`(`skyroom_room_id`);

import { Module } from '@nestjs/common';
import {
  OrganizationController,
  SettingsController,
} from './settings.controller';
import { SettingsService } from './settings.service';

@Module({
  controllers: [SettingsController, OrganizationController],
  providers: [SettingsService],
  exports: [SettingsService],
})
export class SettingsModule {}

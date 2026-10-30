import { Module } from "@nestjs/common";
import { MembershipModule } from "../organizations/membership/membership.module.js";
import { SearchController } from "./search.controller.js";
import { SearchRepository } from "./search.repository.js";
import { SearchService } from "./search.service.js";

@Module({
  imports: [MembershipModule],
  controllers: [SearchController],
  providers: [SearchService, SearchRepository],
})
export class SearchModule {}

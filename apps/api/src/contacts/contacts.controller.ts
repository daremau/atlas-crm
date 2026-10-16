import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import {
  archiveContactRequestSchema,
  contactListQuerySchema,
  createContactRequestSchema,
  updateContactRequestSchema,
} from "@atlas/contracts";
import type {
  ArchiveContactRequest,
  Contact,
  ContactListQuery,
  CreateContactRequest,
  Page,
  UpdateContactRequest,
} from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { ContactsService } from "./contacts.service.js";

const contactIdPipe = new ZodValidationPipe(z.uuid());

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Every handler
// declares its capability; the route audit and the endpoint x role matrix keep that honest.
@Controller("organizations/:orgId/contacts")
@OrgScoped()
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get()
  @RequireCapability("contacts.read")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(contactListQuerySchema)) query: ContactListQuery,
  ): Promise<Page<Contact>> {
    return this.contacts.list(user, orgId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability("contacts.write")
  create(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Body(new ZodValidationPipe(createContactRequestSchema)) body: CreateContactRequest,
  ): Promise<Contact> {
    return this.contacts.create(user, orgId, body);
  }

  @Get(":contactId")
  @RequireCapability("contacts.read")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("contactId", contactIdPipe) contactId: string,
  ): Promise<Contact> {
    return this.contacts.get(user, orgId, contactId);
  }

  @Patch(":contactId")
  @RequireCapability("contacts.write")
  update(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("contactId", contactIdPipe) contactId: string,
    @Body(new ZodValidationPipe(updateContactRequestSchema)) body: UpdateContactRequest,
  ): Promise<Contact> {
    return this.contacts.update(user, orgId, contactId, body);
  }

  @Post(":contactId/archive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability("contacts.write")
  archive(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("contactId", contactIdPipe) contactId: string,
    @Body(new ZodValidationPipe(archiveContactRequestSchema)) body: ArchiveContactRequest,
  ): Promise<Contact> {
    return this.contacts.archive(user, orgId, contactId, body);
  }

  @Post(":contactId/unarchive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability("contacts.write")
  unarchive(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("contactId", contactIdPipe) contactId: string,
    @Body(new ZodValidationPipe(archiveContactRequestSchema)) body: ArchiveContactRequest,
  ): Promise<Contact> {
    return this.contacts.unarchive(user, orgId, contactId, body);
  }
}

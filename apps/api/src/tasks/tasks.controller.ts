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
  createTaskRequestSchema,
  taskListQuerySchema,
  taskVersionRequestSchema,
  updateTaskRequestSchema,
} from "@atlas/contracts";
import type {
  CreateTaskRequest,
  Page,
  Role,
  Task,
  TaskListQuery,
  TaskVersionRequest,
  UpdateTaskRequest,
} from "@atlas/contracts";
import { CurrentUser } from "../auth/current-user.decorator.js";
import type { RequestUser } from "../auth/request-user.js";
import { ZodValidationPipe } from "../common/errors/zod-validation.pipe.js";
import { CurrentMembership } from "../organizations/membership/current-membership.decorator.js";
import { OrgScoped } from "../organizations/membership/org-scoped.decorator.js";
import { RequireCapability } from "../organizations/membership/require-capability.decorator.js";
import { TasksService } from "./tasks.service.js";

const taskIdPipe = new ZodValidationPipe(z.uuid());
const versionPipe = new ZodValidationPipe(taskVersionRequestSchema);

/**
 * Writes accept EITHER capability (D-069): the guard admits `tasks.write.all` and `tasks.write.own`
 * callers, and the service (or, for complete/reopen, the RPC) then applies the assignee rule.
 */
const WRITE = ["tasks.write.all", "tasks.write.own"] as const;

interface Membership {
  organizationId: string;
  role: Role;
}

// `orgId` is validated and membership-checked by the guards behind `@OrgScoped()`. Every handler
// declares its capability; the route audit and the endpoint x role matrix keep that honest.
@Controller("organizations/:orgId/tasks")
@OrgScoped()
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Get()
  @RequireCapability("tasks.read.all")
  list(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Query(new ZodValidationPipe(taskListQuerySchema)) query: TaskListQuery,
  ): Promise<Page<Task>> {
    return this.tasks.list(user, orgId, query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @RequireCapability(WRITE)
  create(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Body(new ZodValidationPipe(createTaskRequestSchema)) body: CreateTaskRequest,
  ): Promise<Task> {
    return this.tasks.create(user, orgId, membership.role, body);
  }

  @Get(":taskId")
  @RequireCapability("tasks.read.all")
  get(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("taskId", taskIdPipe) taskId: string,
  ): Promise<Task> {
    return this.tasks.get(user, orgId, taskId);
  }

  @Patch(":taskId")
  @RequireCapability(WRITE)
  update(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Param("taskId", taskIdPipe) taskId: string,
    @Body(new ZodValidationPipe(updateTaskRequestSchema)) body: UpdateTaskRequest,
  ): Promise<Task> {
    return this.tasks.update(user, orgId, membership.role, taskId, body);
  }

  /** The only way to complete a task (D-068); the RPC enforces the assignee rule itself. */
  @Post(":taskId/complete")
  @HttpCode(HttpStatus.OK)
  @RequireCapability(WRITE)
  complete(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("taskId", taskIdPipe) taskId: string,
    @Body(versionPipe) body: TaskVersionRequest,
  ): Promise<Task> {
    return this.tasks.complete(user, orgId, taskId, body);
  }

  @Post(":taskId/reopen")
  @HttpCode(HttpStatus.OK)
  @RequireCapability(WRITE)
  reopen(
    @CurrentUser() user: RequestUser,
    @Param("orgId") orgId: string,
    @Param("taskId", taskIdPipe) taskId: string,
    @Body(versionPipe) body: TaskVersionRequest,
  ): Promise<Task> {
    return this.tasks.reopen(user, orgId, taskId, body);
  }

  @Post(":taskId/archive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability(WRITE)
  archive(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Param("taskId", taskIdPipe) taskId: string,
    @Body(versionPipe) body: TaskVersionRequest,
  ): Promise<Task> {
    return this.tasks.archive(user, orgId, membership.role, taskId, body);
  }

  @Post(":taskId/unarchive")
  @HttpCode(HttpStatus.OK)
  @RequireCapability(WRITE)
  unarchive(
    @CurrentUser() user: RequestUser,
    @CurrentMembership() membership: Membership,
    @Param("orgId") orgId: string,
    @Param("taskId", taskIdPipe) taskId: string,
    @Body(versionPipe) body: TaskVersionRequest,
  ): Promise<Task> {
    return this.tasks.unarchive(user, orgId, membership.role, taskId, body);
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CategoriesService } from './categories.service.js';
import { CreateCategoryDto } from './dto/create-category.dto.js';
import { UpdateCategoryDto } from './dto/update-category.dto.js';
import { QueryCategoryDto } from './dto/query-category.dto.js';
import {
  CategoryListSuccessResponseDto,
  CategorySuccessResponseDto,
} from './dto/category-response.dto.js';
import { Public, RequirePermissions, StandardPermissions } from '@app/auth';
import { buildSuccessResponse } from '@app/common';

@ApiTags('Service Categories')
@ApiBearerAuth()
@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @RequirePermissions(StandardPermissions.CATALOG_CREATE)
  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Create a new service category',
    description:
      'Admin endpoint to create a new category or subcategory with unique name validation',
  })
  @ApiBody({ type: CreateCategoryDto })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description: 'Category created successfully',
    type: CategorySuccessResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid input data',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Parent category not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Duplicate category name under parent',
  })
  async create(@Body() dto: CreateCategoryDto) {
    const data = await this.categoriesService.create(dto);
    return buildSuccessResponse(data, 'Tạo danh mục dịch vụ thành công', 201);
  }

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Get list of service categories',
    description:
      'Public endpoint to fetch categories with pagination, search, active status, and multi-select parentId filtering (comma-separated or repeated query params)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'List of categories',
    type: CategoryListSuccessResponseDto,
  })
  async findAll(@Query() query: QueryCategoryDto) {
    const data = await this.categoriesService.findAll(query);
    return buildSuccessResponse(data, 'Lấy danh sách danh mục thành công');
  }

  @Public()
  @Get(':id')
  @ApiOperation({
    summary: 'Get service category detail',
    description:
      'Public/Admin endpoint to get category details with children subcategories and associated services',
  })
  @ApiParam({ name: 'id', description: 'Category UUID', type: String })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category detail',
    type: CategorySuccessResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found',
  })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    const data = await this.categoriesService.findOne(id);
    return buildSuccessResponse(data, 'Lấy chi tiết danh mục thành công');
  }

  @RequirePermissions(StandardPermissions.CATALOG_UPDATE)
  @Patch(':id')
  @ApiOperation({
    summary: 'Update a service category',
    description:
      'Admin endpoint to update category information with hierarchy cycle prevention and uniqueness checks',
  })
  @ApiParam({ name: 'id', description: 'Category UUID', type: String })
  @ApiBody({ type: UpdateCategoryDto })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category updated successfully',
    type: CategorySuccessResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Invalid input or circular parent dependency',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category or parent not found',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'Duplicate category name',
  })
  async update(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Body() dto: UpdateCategoryDto,
  ) {
    const data = await this.categoriesService.update(id, dto);
    return buildSuccessResponse(data, 'Cập nhật danh mục dịch vụ thành công');
  }

  @RequirePermissions(StandardPermissions.CATALOG_UPDATE)
  @Patch(':id/status')
  @ApiOperation({
    summary: 'Enable or disable a category',
    description:
      'Admin endpoint to quickly toggle or set the active status of a category',
  })
  @ApiParam({ name: 'id', description: 'Category UUID', type: String })
  @ApiQuery({
    name: 'isActive',
    required: false,
    type: Boolean,
    description: 'Explicit active status. If omitted, toggles current status.',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category status updated',
    type: CategorySuccessResponseDto,
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found',
  })
  async toggleStatus(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('isActive') isActive?: boolean,
  ) {
    const data = await this.categoriesService.toggleStatus(id, isActive);
    return buildSuccessResponse(data, 'Cập nhật trạng thái danh mục thành công');
  }

  @RequirePermissions(StandardPermissions.CATALOG_DELETE)
  @Delete(':id')
  @ApiOperation({
    summary: 'Delete or disable a service category',
    description:
      'Admin endpoint to soft-delete (deactivate) or hard-delete (when ?hard=true) a category',
  })
  @ApiParam({ name: 'id', description: 'Category UUID', type: String })
  @ApiQuery({
    name: 'hard',
    required: false,
    type: Boolean,
    description:
      'If true, permanently deletes the category from DB (must have no children or services)',
  })
  @ApiResponse({
    status: HttpStatus.OK,
    description: 'Category deleted or deactivated',
  })
  @ApiResponse({
    status: HttpStatus.BAD_REQUEST,
    description: 'Cannot delete category with dependent records',
  })
  @ApiResponse({
    status: HttpStatus.NOT_FOUND,
    description: 'Category not found',
  })
  async remove(
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: string,
    @Query('hard') hard?: boolean,
  ) {
    const result = await this.categoriesService.remove(id, String(hard) === 'true');
    return buildSuccessResponse(result, 'Xóa hoặc vô hiệu hóa danh mục thành công');
  }
}

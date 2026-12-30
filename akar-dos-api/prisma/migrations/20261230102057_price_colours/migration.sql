-- AlterTable
ALTER TABLE "price_list" ADD COLUMN     "colours" TEXT[] DEFAULT ARRAY[]::TEXT[];

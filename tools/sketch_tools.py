"""SketchPad operation tools."""

from SimpleLLMFunc import tool
from typing import Optional, Any, Tuple, List
import uuid
from .common import print_tool_output
from context.conversation_manager import get_current_sketch_pad


@tool(
    name="sketch_pad_operations",
    description="Store, retrieve, search and manage data in SketchPad. Supports key-value storage with automatic summarization.",
)
async def sketch_pad_operations(
    operation: str,
    key: Optional[str] = None,
    value: Optional[str] = None,
    tags: Optional[str] = None,
    search_query: Optional[str] = None,
    ttl: Optional[int] = None,
) -> str:
    """
    Perform operations on SketchPad storage.

    Args:
        operation: One of "store", "retrieve", "delete", "list", "search_tags", "search", "clear", "stats"
        key: Key for store/retrieve/delete operations
        value: Value to store (required for store operation)
        tags: Comma-separated tags for store operation, marking the item with specific labels
        search_query: Query for search operations
        ttl: Time to live in seconds (optional for store)

    Returns:
        str: Result of the operation
    """

    sketch_pad = get_current_sketch_pad()

    if sketch_pad is None:
        return "Error: No active conversation context. SketchPad operations must be called within a conversation context."

    try:
        if operation == "store":
            if not value:
                return "Error: value is required for store operation"

            # Parse tags
            tag_set = set()
            if tags:
                tag_set = set(tag.strip() for tag in tags.split(","))

            # Generate a stable default key when none is provided.
            actual_key_input = key or f"item_{uuid.uuid4().hex[:8]}"

            actual_key = await sketch_pad.set_item(
                key=actual_key_input,
                value=value,
                ttl=ttl,
                summary=None,
                tags=tag_set,
            )

            print_tool_output(
                title="✅ SketchPad Store Succeeded",
                content=f"Key: {actual_key}\nValue length: {len(str(value))} chars\nTags: {tags or 'None'}",
            )
            return f"Stored successfully with key: {actual_key}"

        elif operation == "retrieve":
            if not key:
                return "Error: key is required for retrieve operation"

            value = sketch_pad.get_value(key)
            if value is None:
                print_tool_output(
                    "❌ SketchPad Retrieve Failed", f"Key '{key}' not found"
                )
                return f"Key '{key}' not found"

            value_str = str(value)
            print_tool_output(
                title="✅ SketchPad Retrieve Succeeded",
                content=(
                    f"Key: {key}\nValue: {value_str[:200]}..."
                    if len(value_str) > 200
                    else f"Key: {key}\nValue: {value_str}"
                ),
            )
            return value_str

        elif operation == "delete":
            if not key:
                return "Error: key is required for delete operation"

            success = sketch_pad.delete(key)
            if success:
                print_tool_output(
                    "✅ SketchPad Delete Succeeded", f"Key '{key}' deleted"
                )
                return f"Key '{key}' deleted successfully"
            else:
                print_tool_output(
                    "❌ SketchPad Delete Failed", f"Key '{key}' not found"
                )
                return f"Key '{key}' not found"

        elif operation == "list":
            items = sketch_pad.list_items(include_value=False)
            if not items:
                return "SketchPad is empty"

            result = "SketchPad contents:\n"
            for list_item in items:
                summary = list_item.summary or "No summary"
                result += f"- {list_item.key}: {summary[:50]}...\n"

            print_tool_output("📋 SketchPad Contents", result)
            return result

        elif operation == "search_tags":
            if not search_query:
                return "Error: search_query is required for search_tags operation"

            # Parse tag query
            tag_set = set(tag.strip() for tag in search_query.split(","))
            results_raw = sketch_pad.search_by_tags(tag_set)
            results_tags: List[Tuple[str, Any]] = list(results_raw)

            if not results_tags:
                return f"No items found with tags: {search_query}"

            result = f"Found {len(results_tags)} items with tags '{search_query}':\n"
            for key, tag_item in results_tags[:5]:
                summary = tag_item.summary or "No summary"
                result += f"- {key}: {summary[:50]}...\n"

            print_tool_output("🔍 SketchPad Tag Search Results", result)
            return result

        elif operation == "search":
            if not search_query:
                return "Error: search_query is required for search operation"

            results_raw = sketch_pad.search_by_content(search_query)
            results_content: List[Tuple[str, Any]] = list(results_raw)

            if not results_content:
                return f"No items found for query: {search_query}"

            result = f"Found {len(results_content)} items for '{search_query}':\n"
            for key, content_item in results_content[:5]:
                summary = content_item.summary or "No summary"
                result += f"- {key}: {summary[:50]}...\n"

            print_tool_output("🔍 SketchPad Content Search Results", result)
            return result

        elif operation == "clear":
            sketch_pad.clear()
            print_tool_output("🗑️ SketchPad Cleared", "All items have been removed")
            return "SketchPad cleared successfully"

        elif operation == "stats":
            stats = sketch_pad.get_statistics()
            result = "SketchPad Statistics:\n"
            result += f"- Total items: {stats.total_items}\n"
            result += f"- Max items: {stats.max_items}\n"
            result += f"- Items with summary: {stats.items_with_summary}\n"
            result += f"- Total accesses: {stats.total_accesses}\n"
            result += f"- Memory usage: {stats.memory_usage_percent:.1f}%\n"
            if getattr(stats, "popular_tags", None):
                result += f"- Popular tags: {', '.join(stats.popular_tags.keys())}\n"
            if getattr(stats, "content_types", None):
                result += f"- Content types: {', '.join(stats.content_types.keys())}\n"

            print_tool_output("📊 SketchPad Statistics", result)
            return result

        else:
            return f"Error: Unknown operation '{operation}'. Supported: store, retrieve, delete, list, search_tags, search, clear, stats"

    except Exception as e:
        error_msg = f"SketchPad operation failed: {str(e)}"
        print_tool_output("❌ SketchPad Operation Failed", error_msg)
        return error_msg

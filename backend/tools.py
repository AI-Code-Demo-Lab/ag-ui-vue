"""
Tools for the AG-UI demo.

常规工具实现（无需人类确认）。
HITL 工具在 agent.py 中使用 LangGraph interrupt() 直接实现。
"""

from datetime import datetime
from typing import Literal
import pytz


# HITL 工具名称列表（用于前端识别）
HITL_TOOLS = ["confirm_action", "send_email", "delete_data"]


# ============================================
# 常规工具（无需确认）
# ============================================


def get_weather(
    city: str,
    unit: Literal["celsius", "fahrenheit"] = "celsius"
) -> dict:
    """
    Get weather information for a city.
    This is a mock implementation that returns simulated weather data.
    
    Args:
        city: The name of the city to get weather for
        unit: Temperature unit, either 'celsius' or 'fahrenheit'
    
    Returns:
        A dictionary containing weather information
    """
    # Mock weather data
    weather_conditions = [
        "晴朗", "多云", "阴天", "小雨", "阵雨", "雷阵雨", "小雪", "雾"
    ]
    
    # Generate mock data based on city name hash for consistency
    city_hash = hash(city) % 100
    
    # Temperature range based on hash
    base_temp = 15 + (city_hash % 20)  # 15-34°C range
    
    if unit == "fahrenheit":
        temperature = round(base_temp * 9 / 5 + 32, 1)
        temp_unit = "°F"
    else:
        temperature = base_temp
        temp_unit = "°C"
    
    # Other weather metrics
    humidity = 40 + (city_hash % 50)  # 40-89%
    wind_speed = 5 + (city_hash % 25)  # 5-29 km/h
    condition = weather_conditions[city_hash % len(weather_conditions)]
    
    # Air quality index
    aqi_levels = ["优", "良", "轻度污染", "中度污染"]
    aqi = aqi_levels[city_hash % 3]  # Mostly good air quality
    
    return {
        "city": city,
        "temperature": temperature,
        "unit": temp_unit,
        "humidity": f"{humidity}%",
        "wind_speed": f"{wind_speed} km/h",
        "condition": condition,
        "air_quality": aqi,
        "forecast": f"未来24小时：{condition}，气温{temperature}{temp_unit}左右"
    }


def get_current_datetime(timezone: str = "Asia/Shanghai") -> dict:
    """
    Get the current date and time.
    
    Args:
        timezone: Timezone name (e.g., 'Asia/Shanghai', 'America/New_York', 'Europe/London')
    
    Returns:
        A dictionary containing current date and time information
    """
    try:
        tz = pytz.timezone(timezone)
    except pytz.exceptions.UnknownTimeZoneError:
        tz = pytz.timezone("Asia/Shanghai")
        timezone = "Asia/Shanghai"
    
    now = datetime.now(tz)
    
    # Chinese weekday names
    weekdays = ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"]
    weekday = weekdays[now.weekday()]
    
    return {
        "timezone": timezone,
        "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%H:%M:%S"),
        "weekday": weekday,
        "year": now.year,
        "month": now.month,
        "day": now.day,
        "hour": now.hour,
        "minute": now.minute,
        "formatted": f"{now.strftime('%Y年%m月%d日')} {weekday} {now.strftime('%H:%M:%S')}"
    }

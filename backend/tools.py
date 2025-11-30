"""
Tools for the AG-UI demo.
Includes regular tools and Human-in-the-Loop (HITL) tools.
"""

import random
from datetime import datetime
from typing import Literal, Optional
import pytz


# ============================================
# Human-in-the-Loop (HITL) 工具定义
# 这些工具需要用户确认才能执行
# ============================================

# HITL 工具名称列表（用于前端识别）
HITL_TOOLS = ["confirm_action", "send_email", "delete_data"]


def confirm_action(
    action: str,
    importance: Literal["low", "medium", "high", "critical"] = "medium",
    details: Optional[str] = None
) -> dict:
    """
    请求用户确认一个操作。
    此工具会暂停执行，等待用户批准或拒绝。
    
    Args:
        action: 需要确认的操作描述
        importance: 操作的重要性级别
        details: 操作的详细说明（可选）
    
    Returns:
        包含确认请求信息的字典
    """
    return {
        "type": "confirmation_request",
        "action": action,
        "importance": importance,
        "details": details,
        "message": f"请确认是否执行: {action}"
    }


def send_email(
    to: str,
    subject: str,
    body: str,
    cc: Optional[str] = None
) -> dict:
    """
    发送电子邮件（需要用户确认）。
    
    Args:
        to: 收件人邮箱地址
        subject: 邮件主题
        body: 邮件正文
        cc: 抄送地址（可选）
    
    Returns:
        包含邮件发送请求信息的字典
    """
    return {
        "type": "email_request",
        "to": to,
        "subject": subject,
        "body": body,
        "cc": cc,
        "message": f"准备发送邮件给 {to}"
    }


def delete_data(
    data_type: str,
    identifier: str,
    reason: Optional[str] = None
) -> dict:
    """
    删除数据（需要用户确认）。
    
    Args:
        data_type: 数据类型（如 "file", "record", "account"）
        identifier: 数据标识符
        reason: 删除原因（可选）
    
    Returns:
        包含删除请求信息的字典
    """
    return {
        "type": "delete_request",
        "data_type": data_type,
        "identifier": identifier,
        "reason": reason,
        "message": f"准备删除 {data_type}: {identifier}",
        "warning": "⚠️ 此操作不可撤销"
    }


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
